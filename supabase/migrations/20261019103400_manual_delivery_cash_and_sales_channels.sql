-- Historical channels are unknown; only newly opened orders default to Warehouse.
alter table public.orders
 add column delivery_fee_mode text not null default 'distance' check(delivery_fee_mode in ('distance','manual')),
 add column sales_channel text check(sales_channel in ('warehouse','bobshop','gumtree')),
 add column sales_channel_reference text check(length(sales_channel_reference)<=100);
alter table public.orders alter column sales_channel set default 'warehouse';
alter table public.orders add constraint orders_channel_reference check(sales_channel_reference is null or sales_channel in ('bobshop','gumtree'));
create index orders_sales_channel_idx on public.orders(sales_channel,created_at desc);
alter table public.orders drop constraint orders_delivery_is_complete;
alter table public.orders add constraint orders_delivery_is_complete check(not delivery or (
 coalesce(btrim(delivery_address),'')<>'' and (delivery_fee_mode='manual' or delivery_km is not null)));

create or replace function app.orders_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.code       := coalesce(nullif(btrim(new.code), ''), app.next_order_code());
    new.created_by := coalesce(new.created_by, (select auth.uid()));
  else
    new.code       := old.code;
    new.created_at := old.created_at;
    new.created_by := old.created_by;

    if old.status = 'paid' and new.status = 'draft'
       and exists (
         select 1
         from public.order_lines l
         join public.item_units i on i.id = l.item_unit_id
         where l.order_id = new.id and i.status = 'sold'
       ) then
      raise exception
        'A paid order cannot be edited back into a draft while its machines are still sold. Use reopen_order().'
        using errcode = 'check_violation';
    end if;

    if old.status = 'void' and new.status <> 'void' then
      raise exception 'A voided order stays voided. Start a new one.'
        using errcode = 'check_violation';
    end if;

    if new.kind is distinct from old.kind
       and (old.status <> 'draft' or old.sold_by is not null or old.plan_confirmed_at is not null) then
      raise exception 'A confirmed order cannot change purchase option.' using errcode = 'check_violation';
    end if;
  end if;

  if new.kind = 'sale' then
    new.hire_start       := null;
    new.hire_end         := null;
    new.hire_returned_at := null;
  elsif new.status = 'draft' then
    new.sold_total_cents:=case when app.hire_days(new.hire_start,new.hire_end) is not null then
      (select sum(public.hire_fee_cents(l.list_price_cents,app.hire_days(new.hire_start,new.hire_end))) from public.order_lines l where l.order_id=new.id)
      else null end;
  end if;

  if not new.delivery then
    new.delivery_fee_cents:=0;
    new.delivery_km:=null; new.delivery_km_source:=null;
  elsif new.delivery_fee_mode='distance' then
    new.delivery_fee_cents:=public.delivery_fee_cents(new.delivery_km);
  else
    -- The manual amount REPLACES the calculator result. Unrelated order writes
    -- preserve this value, including payment recording and invoice issuance.
    new.delivery_km:=null; new.delivery_km_source:=null;
  end if;
  new.sales_channel_reference:=nullif(btrim(new.sales_channel_reference),'');
  if new.sales_channel is distinct from 'bobshop' and new.sales_channel is distinct from 'gumtree' then new.sales_channel_reference:=null; end if;

  if new.purchase_option is distinct from 'asset_finance' then
    new.installation_quote_cents:=null; new.installation_accepted:=false;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function app.guard_sale_plan() returns trigger language plpgsql security definer set search_path='' as $$
declare paid bigint;
begin
  if tg_op='DELETE' then
    if old.plan_confirmed_at is not null then raise exception 'Cancel this agreement instead of deleting its history.'; end if;
    return old;
  end if;
  if new.kind='hire' then
    if new.sale_plan is not null and (tg_op='INSERT' or old.kind='hire') then raise exception 'Sale terms do not apply to a hire.'; end if;
    new.sale_plan:=null;
  end if;
  if tg_op='UPDATE' and old.plan_confirmed_at is not null then
    if row(new.sale_plan,new.plan_start,new.plan_months,new.plan_payment_day,new.plan_deposit_cents,new.plan_final_due,new.plan_confirmed_at,new.sold_total_cents,new.lead_id,new.kind)
      is distinct from row(old.sale_plan,old.plan_start,old.plan_months,old.plan_payment_day,old.plan_deposit_cents,old.plan_final_due,old.plan_confirmed_at,old.sold_total_cents,old.lead_id,old.kind) then
      raise exception 'Confirmed terms are fixed. Cancel and create a new agreement to change them.';
    end if;
    if new.status='draft' and new.delivery_fee_cents is distinct from old.delivery_fee_cents then
      select coalesce(sum(case when entry_kind='payment' then amount_cents else -amount_cents end),0) into paid from public.order_receipts where order_id=new.id;
      if paid>0 and new.sold_total_cents+new.delivery_fee_cents+(case when new.installation_accepted then coalesce(new.installation_quote_cents,0) else 0 end)<=paid then
        raise exception 'The revised total must stay above money already received. Cancel and correct the agreement if a refund is needed.';
      end if;
    end if;
    if old.status='paid' and new.status='draft' then raise exception 'A paid payment plan cannot be reopened. Cancel it and retain the payment history.'; end if;
  end if;

  if new.kind='sale' and new.status='paid' and (tg_op='INSERT' or old.status<>'paid') then
    if new.sale_plan is null then raise exception 'Choose the sale terms first.'; end if;
    if new.sale_plan<>'immediate' then
      select coalesce(sum(case when entry_kind='payment' then amount_cents else -amount_cents end),0) into paid from public.order_receipts where order_id=new.id;
      if new.plan_confirmed_at is null or paid<(new.sold_total_cents+new.delivery_fee_cents+case when new.installation_accepted then coalesce(new.installation_quote_cents,0) else 0 end) then
        raise exception 'Record the actual payments until the outstanding balance is zero.';
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.record_order_receipt(p_order_id uuid,p_amount bigint,p_method public.payment_method,p_reference text,p_date date,p_request_id uuid,p_refund boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders%rowtype; net bigint; result jsonb; previous public.order_receipts%rowtype;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  select * into o from public.orders where id=p_order_id for update;
  if not found then raise exception 'Order not found.'; end if;
  select * into previous from public.order_receipts where request_id=p_request_id;
  if found then
    if previous.order_id<>p_order_id or previous.amount_cents<>p_amount or previous.method<>p_method or previous.reference<>btrim(p_reference) or previous.received_on<>p_date or (previous.entry_kind='refund')<>p_refund then raise exception 'This request was already used for a different payment.'; end if;
    return jsonb_build_object('code',o.code,'items','[]'::jsonb);
  end if;
  if o.plan_confirmed_at is null and o.status<>'paid' and not exists(select 1 from public.order_receipts where order_id=p_order_id) then raise exception 'Confirm the agreement or full payment first.'; end if;
  if p_refund is null or p_amount is null or p_amount<=0 or p_method is null or coalesce(btrim(p_reference),'')='' or p_request_id is null or p_date is null or p_date<coalesce(o.plan_start,(o.created_at at time zone 'Africa/Johannesburg')::date) or p_date>(now() at time zone 'Africa/Johannesburg')::date then raise exception 'Enter the actual amount, method, reference and payment date.'; end if;
  select coalesce(sum(case when entry_kind='payment' then amount_cents else -amount_cents end),0) into net from public.order_receipts where order_id=p_order_id;
  if p_refund then
    if p_method::text not in ('cash','card_machine','bank_transfer') then raise exception 'Choose Cash, Card machine or EFT for a refund.'; end if;
    if p_amount>(case when o.status='void' then net else greatest(net-o.charged_total_cents,0) end) then
      raise exception 'A refund cannot exceed the amount owed back to the customer.';
    end if;
  else
    if p_method::text not in ('cash','card_machine','bank_transfer','payjustnow') then raise exception 'Choose a supported payment method.'; end if;
    if o.status not in ('draft','paid') or p_amount>o.charged_total_cents-net then raise exception 'This payment exceeds the outstanding balance or the order is closed.'; end if;
    if o.status='draft' then perform app.refuse_unsellable_lines(p_order_id); end if;
  end if;
  insert into public.order_receipts(order_id,amount_cents,entry_kind,method,reference,received_on,recorded_by,request_id)
    values(p_order_id,p_amount,case when p_refund then 'refund' else 'payment' end,p_method,btrim(p_reference),p_date,auth.uid(),p_request_id);
  if not p_refund and o.status='draft' and net+p_amount=o.charged_total_cents then
    if o.kind='hire' then result:=public.confirm_hire_paid(p_order_id,p_method,p_reference);
    else result:=public.confirm_order_paid(p_order_id,o.sold_total_cents,p_method,p_reference); end if;
  else
    result:=jsonb_build_object('code',o.code,'items','[]'::jsonb);
  end if;
  return result;
end $$;

comment on column public.orders.delivery_fee_mode is 'Distance calculator or a manual amount replacing its fee.';
comment on column public.orders.sales_channel is 'Where the sale originated, independent of its payment method. Null means historical channel unrecorded.';
notify pgrst,'reload schema';
