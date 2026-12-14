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
      -- goods total on a confirmed sale. Direct writes still fail.
      if pg_trigger_depth()<>2 or old.status<>'draft' or new.status<>'draft'
        or old.kind<>'sale' or old.sale_plan is null or old.sale_plan not in ('layby','reservation','asset_finance')
        or old.purchase_option is distinct from old.sale_plan
        or new.sold_total_cents is distinct from (
          select sum(coalesce(agreed_price_cents,list_price_cents))
          from public.order_lines where order_id=new.id
        ) then
        raise exception 'Confirmed terms are fixed. Cancel and create a new agreement to change them.';
      end if;
      if new.sold_total_cents is null or new.sold_total_cents<=0 then
        raise exception 'The corrected goods total must be above zero.';
      end if;
      revised_total:=new.sold_total_cents+new.delivery_fee_cents
        +case when new.installation_accepted then coalesce(new.installation_quote_cents,0) else 0 end;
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

create or replace function app.refresh_order_invoice(p_order_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare issuer jsonb; o public.orders%rowtype; received bigint;
begin
  select * into o from public.orders where id=p_order_id;
  if not found or o.status='void' or o.lead_id is null or not exists(select 1 from public.order_lines where order_id=p_order_id)
    or (o.kind='hire' and app.hire_days(o.hire_start,o.hire_end) is null) then return; end if;
  received:=app.order_received_cents(p_order_id);
  -- Closing a fully paid agreement will issue the final invoice in this
  -- transaction. An intermediate document would burn an extra number.
  if o.status='draft' and o.sale_plan in ('layby','reservation','asset_finance') and o.plan_confirmed_at is not null
    and received>=o.charged_total_cents then return; end if;
  select document->'issuer' into issuer from public.order_invoices where order_id=p_order_id order by issued_at desc,number desc limit 1;
  if issuer is not null then
    perform public.issue_invoice(p_order_id,case when o.status='paid' or received>0 then 'invoice' else 'proforma' end,issuer);
  end if;
end $$;

-- A change maps a line id to {before, cents}. Use the same order lock as
-- record_order_receipt so the preview cannot silently turn into a different
-- balance. Only the staff RPC may write the protected order lines.
create function app.correct_order_prices(
  p_order_id uuid, p_changes jsonb, p_expected_total bigint, p_expected_received bigint
) returns void language plpgsql security definer set search_path='' as $$
declare
  sale public.orders%rowtype;
  payment public.order_receipts%rowtype;
  unit_line public.order_lines%rowtype;
  received bigint;
  n integer;
  idx integer:=0;
  asking numeric;
  split_total boolean;
  running bigint:=0;
  previous bigint;
  price bigint;
  change jsonb;
  prices jsonb:='{}';
  changed boolean:=false;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  select * into sale from public.orders where id=p_order_id for update;
  if not found or sale.status<>'draft' or sale.kind<>'sale' or sale.plan_confirmed_at is null
    or sale.sale_plan is null or sale.sale_plan not in ('layby','reservation','asset_finance')
    or sale.purchase_option is distinct from sale.sale_plan then
    raise exception 'Prices can only be corrected on an open sale agreement.';
  end if;
  received:=app.order_received_cents(p_order_id);
  if sale.charged_total_cents is distinct from p_expected_total or received is distinct from p_expected_received then
    raise exception 'The order total or payments changed. Refresh the order and check the balance.';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'object' or p_changes='{}'::jsonb then
    raise exception 'Choose at least one unit to correct.';
  end if;
  if exists(select 1 from jsonb_object_keys(p_changes) as k(key) where not exists (
      select 1 from public.order_lines where order_id=p_order_id and id::text=k.key
  )) then raise exception 'That unit is not on this order.'; end if;

  -- With a negotiated total, preserve the original share of every other unit.
  -- Match confirm_order_paid exactly, including remainder cents on the last unit.
  select count(*),sum(list_price_cents),count(agreed_price_cents)=0 and sum(list_price_cents)<>sale.sold_total_cents
    into n,asking,split_total from public.order_lines where order_id=p_order_id;
  for unit_line in select * from public.order_lines where order_id=p_order_id order by position,id loop
    idx:=idx+1;
    previous:=case
      when not split_total then coalesce(unit_line.agreed_price_cents,unit_line.list_price_cents)
      when idx=n then sale.sold_total_cents-running
      when asking>0 then floor(sale.sold_total_cents::numeric*unit_line.list_price_cents/asking)::bigint
      else sale.sold_total_cents/n end;
    running:=running+previous;
    price:=previous;
    change:=p_changes->unit_line.id::text;
    if change is not null then
      if jsonb_typeof(change->'cents') is distinct from 'number'
        or (change->>'cents') !~ '^[0-9]{1,10}$' then
        raise exception 'Enter a valid unit selling price.';
      end if;
      if change->'before' is distinct from to_jsonb(previous) then
        raise exception 'A selling price changed. Refresh the order and check the prices.';
      end if;
      price:=(change->>'cents')::bigint;
      if price<>previous then
        changed:=true;
        insert into public.activity_log(actor_id,entity,entity_id,action,summary,before,after)
        values ((select auth.uid()),'order',sale.id,'price_changed',
          sale.code || ' · Corrected price for ' || unit_line.unit_code,
          jsonb_build_object('unit',unit_line.unit_code,'price_cents',previous),
          jsonb_build_object('unit',unit_line.unit_code,'price_cents',price));
      end if;
    end if;
    if split_total or price<>previous then
      prices:=prices || jsonb_build_object(unit_line.id,price);
    end if;
  end loop;
  if not changed then return; end if;

  -- One statement: AFTER triggers see the final set of prices, never a
  -- temporary underpayment, overpayment or intermediate invoice.
  update public.order_lines as line
    set agreed_price_cents=case when split_total then p.value::bigint
      else nullif(p.value::bigint,line.list_price_cents) end
    from jsonb_each_text(prices) as p
    where line.order_id=p_order_id and line.id=p.key::uuid;

  select * into sale from public.orders where id=p_order_id;
  if sale.charged_total_cents=received then
    select * into payment from public.order_receipts
    where order_id=p_order_id and entry_kind='payment'
    order by received_on desc,recorded_at desc,id desc limit 1;
    perform public.confirm_order_paid(p_order_id,sale.sold_total_cents,payment.method,payment.reference);
  end if;
end $$;
revoke all on function app.correct_order_prices(uuid,jsonb,bigint,bigint) from public,anon;
grant execute on function app.correct_order_prices(uuid,jsonb,bigint,bigint) to authenticated;

create function public.correct_order_prices(
  p_order_id uuid, p_changes jsonb, p_expected_total bigint, p_expected_received bigint
) returns void language sql security invoker set search_path='' as $$
  select app.correct_order_prices(p_order_id,p_changes,p_expected_total,p_expected_received)
$$;
revoke all on function public.correct_order_prices(uuid,jsonb,bigint,bigint) from public,anon;
grant execute on function public.correct_order_prices(uuid,jsonb,bigint,bigint) to authenticated;

notify pgrst,'reload schema';
