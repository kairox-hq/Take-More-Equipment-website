create or replace function app.guard_sale_plan() returns trigger
language plpgsql security definer set search_path='' as $$
declare paid bigint; revised_total bigint;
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
    if row(new.sale_plan,new.plan_start,new.plan_months,new.plan_payment_day,new.plan_deposit_cents,new.plan_final_due,new.plan_confirmed_at,new.lead_id,new.kind)
      is distinct from row(old.sale_plan,old.plan_start,old.plan_months,old.plan_payment_day,old.plan_deposit_cents,old.plan_final_due,old.plan_confirmed_at,old.lead_id,old.kind) then
      raise exception 'Confirmed terms are fixed. Cancel and create a new agreement to change them.';
    end if;
    if new.sold_total_cents is distinct from old.sold_total_cents then
      -- Only the update made by the order line's price trigger can revise the
      -- goods total on a confirmed lay-by. Direct writes still fail.
      if pg_trigger_depth()<>2 or old.status<>'draft' or new.status<>'draft'
        or old.sale_plan is distinct from 'layby' or old.purchase_option is distinct from 'layby'
        or new.sold_total_cents is distinct from (
          select sum(coalesce(agreed_price_cents,list_price_cents))
          from public.order_lines where order_id=new.id
        ) then
        raise exception 'Confirmed terms are fixed. Cancel and create a new agreement to change them.';
      end if;
      if new.sold_total_cents is null or new.sold_total_cents<=0 then
        raise exception 'The corrected goods total must be above zero.';
      end if;
      revised_total:=new.sold_total_cents+new.delivery_fee_cents;
      if revised_total<app.order_received_cents(new.id) then
        raise exception 'The corrected total cannot be less than payments already received.';
      end if;
    end if;
    if new.status='draft' and new.delivery_fee_cents is distinct from old.delivery_fee_cents then
      paid:=app.order_received_cents(new.id);
      if paid>0 and new.sold_total_cents+new.delivery_fee_cents+(case when new.installation_accepted then coalesce(new.installation_quote_cents,0) else 0 end)<=paid then
        raise exception 'The revised total must stay above money already received. Cancel and correct the agreement if a refund is needed.';
      end if;
    end if;
    if old.status='paid' and new.status='draft' then raise exception 'A paid payment plan cannot be reopened. Cancel it and retain the payment history.'; end if;
  end if;

  if new.kind='sale' and new.status='paid' and (tg_op='INSERT' or old.status<>'paid') then
    if new.sale_plan is null then raise exception 'Choose the sale terms first.'; end if;
    if new.sale_plan<>'immediate' then
      paid:=app.order_received_cents(new.id);
      if new.plan_confirmed_at is null or paid<(new.sold_total_cents+new.delivery_fee_cents+case when new.installation_accepted then coalesce(new.installation_quote_cents,0) else 0 end) then
        raise exception 'Record the actual payments until the outstanding balance is zero.';
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.set_order_line_price(p_order_id uuid, p_line_id uuid, p_cents bigint)
returns void language plpgsql security definer set search_path='' as $$
declare
  sale public.orders%rowtype;
  unit_line public.order_lines%rowtype;
  payment public.order_receipts%rowtype;
  confirmed_layby boolean;
  line_count bigint;
  asking_total bigint;
  before_price bigint;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  select * into sale from public.orders where id=p_order_id for update;
  if not found or sale.status<>'draft' or sale.kind<>'sale' then
    raise exception 'Unit prices can only change on an open sale.';
  end if;
  confirmed_layby:=sale.plan_confirmed_at is not null
    and sale.sale_plan is not distinct from 'layby'
    and sale.purchase_option is not distinct from 'layby';
  if not confirmed_layby and (sale.plan_confirmed_at is not null
    or (sale.sold_by is null and exists(select 1 from public.order_receipts where order_id=p_order_id))) then
    raise exception 'Unit prices can only change before payment or on a reopened sale without confirmed payment terms.';
  end if;
  if p_cents is not null and p_cents not between 0 and 9999999999 then raise exception 'Enter a valid unit selling price.'; end if;
  select * into unit_line from public.order_lines where id=p_line_id and order_id=p_order_id;
  if not found then raise exception 'That unit is not on this order.'; end if;
  if unit_line.agreed_price_cents is not distinct from p_cents then return; end if;

  if confirmed_layby then
    select count(*),sum(list_price_cents) into line_count,asking_total from public.order_lines where order_id=p_order_id;
    if line_count>1 and sale.sold_total_cents is distinct from asking_total and app.unit_price_total(p_order_id) is null then
      raise exception 'This lay-by has a single agreed total. There is no agreed price for the individual units.';
    end if;
    before_price:=coalesce(unit_line.agreed_price_cents,case when line_count=1 then sale.sold_total_cents end,unit_line.list_price_cents);
  end if;

  update public.order_lines set agreed_price_cents=p_cents where id=p_line_id and order_id=p_order_id;

  if confirmed_layby then
    select * into sale from public.orders where id=p_order_id;
    insert into public.activity_log(actor_id,entity,entity_id,action,summary,before,after)
    values ((select auth.uid()),'order',sale.id,'price_changed',
      sale.code || ' · Corrected price for ' || unit_line.unit_code,
      jsonb_build_object('unit',unit_line.unit_code,'price_cents',before_price),
      jsonb_build_object('unit',unit_line.unit_code,'price_cents',coalesce(p_cents,unit_line.list_price_cents)));

    if sale.charged_total_cents=app.order_received_cents(p_order_id) then
      select * into payment from public.order_receipts
      where order_id=p_order_id and entry_kind='payment'
      order by received_on desc,recorded_at desc,id desc limit 1;
      perform public.confirm_order_paid(p_order_id,sale.sold_total_cents,payment.method,payment.reference);
    end if;
  end if;
end $$;

create or replace function app.refresh_order_invoice(p_order_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare issuer jsonb; o public.orders%rowtype; received bigint;
begin
  select * into o from public.orders where id=p_order_id;
  if not found or o.status='void' or o.lead_id is null or not exists(select 1 from public.order_lines where order_id=p_order_id)
    or (o.kind='hire' and app.hire_days(o.hire_start,o.hire_end) is null) then return; end if;
  received:=app.order_received_cents(p_order_id);
  -- Closing the fully paid lay-by will issue the final invoice in this
  -- transaction. An intermediate document would burn an extra number.
  if o.status='draft' and o.sale_plan='layby' and o.plan_confirmed_at is not null
    and received>=o.charged_total_cents then return; end if;
  select document->'issuer' into issuer from public.order_invoices where order_id=p_order_id order by issued_at desc,number desc limit 1;
  if issuer is not null then
    perform public.issue_invoice(p_order_id,case when o.status='paid' or received>0 then 'invoice' else 'proforma' end,issuer);
  end if;
end $$;
