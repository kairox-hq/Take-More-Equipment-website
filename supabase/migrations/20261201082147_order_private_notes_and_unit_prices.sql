-- Private notes deliberately have no place in any public view or document.
alter table public.items add column private_notes text check (char_length(private_notes) <= 4000);
grant update(private_notes) on public.items to authenticated;
alter table public.orders add column private_notes text check (char_length(private_notes) <= 4000);
alter table public.leads
  add column vat_number text check (char_length(vat_number) <= 80),
  add column business_registration_number text check (char_length(business_registration_number) <= 80);

create function public.set_order_private_notes(p_order_id uuid, p_notes text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode = 'insufficient_privilege'; end if;
  update public.orders set private_notes = nullif(btrim(p_notes), '') where id = p_order_id;
  if not found then raise exception 'Order not found.'; end if;
end;
$$;
revoke all on function public.set_order_private_notes(uuid,text) from public,anon;
grant execute on function public.set_order_private_notes(uuid,text) to authenticated;

-- The asking price remains a snapshot. A null override preserves the original
-- order-wide negotiated total and its existing allocation rules.
alter table public.order_lines add column agreed_price_cents bigint
  check (agreed_price_cents between 0 and 9999999999);

create function app.unit_price_total(p_order_id uuid)
returns bigint language sql stable set search_path = '' as $$
  select case when count(agreed_price_cents)>0 then sum(coalesce(agreed_price_cents,list_price_cents)) end
  from public.order_lines where order_id=p_order_id
$$;
revoke all on function app.unit_price_total(uuid) from public,anon,authenticated;

create function app.enforce_unit_price_total()
returns trigger language plpgsql security definer set search_path = '' as $$
declare total bigint;
begin
  if new.kind = 'sale' and new.status <> 'void' then
    total := app.unit_price_total(new.id);
    if total is not null then
      if new.sold_total_cents is not null and new.sold_total_cents <> total then
        raise exception 'The goods total comes from the unit prices. Edit a unit price to change it.';
      end if;
      new.sold_total_cents := total;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.enforce_unit_price_total() from public,anon,authenticated;
create trigger zz_order_unit_price_total
before update of sold_total_cents,kind,status on public.orders
for each row execute function app.enforce_unit_price_total();

create or replace function app.refresh_order_after_lines() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  oid uuid := case when tg_op='DELETE' then old.order_id else new.order_id end;
  delta bigint;
  total bigint;
begin
  delta := case when tg_op='INSERT' then new.list_price_cents when tg_op='DELETE' then -old.list_price_cents else new.list_price_cents-old.list_price_cents end;
  total := app.unit_price_total(oid);
  if total is null and tg_op <> 'INSERT' and old.agreed_price_cents is not null then
    select coalesce(sum(list_price_cents),0) into total from public.order_lines where order_id=oid;
  end if;
  update public.orders
  set sold_total_cents=case when kind='sale' then
    coalesce(total,case when sold_total_cents is not null then greatest(0,sold_total_cents+delta) end)
    else sold_total_cents end,
    updated_at=now()
  where id=oid and status='draft';
  perform app.refresh_order_invoice(oid);
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger lines_refresh_order on public.order_lines;
create trigger lines_refresh_order after insert or delete or update of list_price_cents,item_id,agreed_price_cents
on public.order_lines for each row execute function app.refresh_order_after_lines();

create function public.set_order_line_price(p_order_id uuid, p_line_id uuid, p_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare sale public.orders%rowtype;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode = 'insufficient_privilege'; end if;
  select * into sale from public.orders where id=p_order_id for update;
  -- A reopened immediate sale keeps its receipts and sold_by marker.
  if not found or sale.status<>'draft' or sale.kind<>'sale' or sale.plan_confirmed_at is not null
    or (sale.sold_by is null and exists(select 1 from public.order_receipts where order_id=p_order_id)) then
    raise exception 'Unit prices can only change before payment or on a reopened sale without confirmed payment terms.';
  end if;
  if p_cents is not null and p_cents not between 0 and 9999999999 then raise exception 'Enter a valid unit selling price.'; end if;
  update public.order_lines set agreed_price_cents=p_cents where id=p_line_id and order_id=p_order_id;
  if not found then raise exception 'That unit is not on this order.'; end if;
end;
$$;
revoke all on function public.set_order_line_price(uuid,uuid,bigint) from public,anon;
grant execute on function public.set_order_line_price(uuid,uuid,bigint) to authenticated;

create function app.document_customer(p_customer public.leads)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'name', p_customer.full_name, 'business', p_customer.business_name,
    'phone', p_customer.phone, 'email', p_customer.email, 'address', p_customer.billing_address
  ) || jsonb_strip_nulls(jsonb_build_object(
    'vat_number', p_customer.vat_number, 'business_registration_number', p_customer.business_registration_number
  ))
$$;
revoke all on function app.document_customer(public.leads) from public,anon,authenticated;

create or replace function public.confirm_order_paid(p_order_id uuid,p_sold_total_cents bigint,p_method public.payment_method,p_reference text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders%rowtype; l record; n integer; asking numeric; unit_total bigint; allocated bigint; running bigint:=0; idx integer:=0; ids uuid[];
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  select * into o from public.orders where id=p_order_id for update;
  if not found or o.status<>'draft' or o.kind<>'sale' then raise exception 'Only an open sale can record this payment.'; end if;
  if o.lead_id is null or coalesce(p_sold_total_cents,0)<=0 or p_method is null then raise exception 'Add a customer, a positive goods total and a payment method first.'; end if;
  perform app.refuse_unsellable_lines(p_order_id);
  select count(*),sum(list_price_cents),array_agg(distinct item_id) into n,asking,ids from public.order_lines where order_id=p_order_id;
  unit_total:=app.unit_price_total(p_order_id);
  if unit_total is not null and p_sold_total_cents<>unit_total then
    raise exception 'The goods total comes from the unit prices. Reload the order before recording payment.';
  end if;
  if n=0 then raise exception 'There are no units on this order.'; end if;
  for l in select * from public.order_lines where order_id=p_order_id order by position,id loop
    idx:=idx+1;
    allocated:=case when unit_total is not null then coalesce(l.agreed_price_cents,l.list_price_cents) when idx=n then p_sold_total_cents-running when asking>0 then floor(p_sold_total_cents::numeric*l.list_price_cents/asking)::bigint else p_sold_total_cents/n end;
    running:=running+allocated;
    update public.order_lines set sold_price_cents=allocated where id=l.id;
    update public.item_units set status='sold',sale_price_cents=allocated,sold_at=now() where id=l.item_unit_id;
  end loop;
  update public.orders set status='paid',sold_total_cents=p_sold_total_cents,payment_method=p_method,payment_reference=nullif(btrim(p_reference),''),paid_at=now(),sold_by=auth.uid() where id=p_order_id returning * into o;
  insert into public.lead_events(lead_id,kind,body,item_id,actor_id) values(o.lead_id,'purchased',o.code||' · '||n||' unit(s) · '||app.rands_text(o.charged_total_cents),case when cardinality(ids)=1 then ids[1] end,auth.uid());
  update public.leads set status='customer' where id=o.lead_id and status<>'customer';
  return jsonb_build_object('code',o.code,'items',to_jsonb(ids),'sold_total_cents',o.sold_total_cents,'delivery_fee_cents',o.delivery_fee_cents,'charged_total_cents',o.charged_total_cents);
end $$;

create or replace function public.issue_invoice(
  p_order_id uuid,
  p_kind     text,
  p_issuer   jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order      public.orders%rowtype;
  v_lead       public.leads%rowtype;
  v_days       integer;
  v_lines      jsonb;
  v_count      integer;
  v_subtotal   bigint;
  v_unit_total bigint;
  v_agreed     bigint;
  v_adjustment bigint;
  v_delivery   jsonb;
  v_hire       jsonb;
  v_fee        bigint;
  v_total      bigint;
  v_number     text;
  v_latest     public.order_invoices%rowtype;
  v_supersedes uuid;
  v_terms      integer;
  v_issued     timestamptz := now();
  v_document   jsonb;
  v_id         uuid;
  v_received bigint;
  v_payments jsonb;
  v_charges jsonb;
begin
  if not app.is_staff() then
    raise exception 'Not permitted' using errcode = 'insufficient_privilege';
  end if;

  if p_kind not in ('proforma', 'invoice') then
    raise exception '% is not a kind of document this issues.', coalesce(p_kind, '(nothing)')
      using errcode = 'check_violation';
  end if;

  if coalesce(btrim(p_issuer ->> 'legal_name'), '') = ''
     or coalesce(btrim(p_issuer ->> 'registration_number'), '') = ''
     or coalesce(btrim(p_issuer ->> 'address'), '') = '' then
    raise exception
      'The business details for the invoice are not configured. Set BUSINESS_LEGAL_NAME, BUSINESS_REGISTRATION_NUMBER and BUSINESS_TRADING_ADDRESS.'
      using errcode = 'check_violation';
  end if;

  if p_issuer ->> 'registration_number' !~ '^[0-9]{4}/[0-9]{6}/[0-9]{2}$'
     or p_issuer ->> 'registration_number' ~ '^0{4}/0{6}/0{2}$' then
    raise exception
      'BUSINESS_REGISTRATION_NUMBER is not a CIPC registration number. It looks like 2026/328785/07, and it must be this company''s own.'
      using errcode = 'check_violation';
  end if;

  if p_issuer ? 'vat_number' then
    raise exception
      'This system issues invoices, not tax invoices, and cannot show VAT. Registering for VAT means recalculating sales already recorded — do that work before setting a VAT number.'
      using errcode = 'feature_not_supported';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'That order does not exist.' using errcode = 'no_data_found';
  end if;

  if v_order.status = 'void' then
    raise exception 'This sale was cancelled. There is nothing to invoice.'
      using errcode = 'check_violation';
  end if;

  if p_kind='invoice' and v_order.status<>'paid' and app.order_received_cents(p_order_id)=0 then
    raise exception 'Record a payment first. Until then it is a proforma.' using errcode='check_violation';
  end if;
  if p_kind='proforma' and v_order.status='paid' then
    raise exception 'This order has a payment record. Issue the invoice instead.' using errcode='check_violation';
  end if;

  if v_order.lead_id is null then
    raise exception 'An invoice needs somebody to be addressed to. Put the customer on the order first.'
      using errcode = 'check_violation';
  end if;

  select * into v_lead from public.leads where id = v_order.lead_id;

  if v_order.kind = 'hire' then
    v_days := app.hire_days(v_order.hire_start, v_order.hire_end);
    if v_days is null then
      raise exception 'A hire needs the day it goes out and the day it comes back before it can be invoiced.'
        using errcode = 'check_violation';
    end if;

    select
      jsonb_agg(
        jsonb_build_object(
          'code',        l.unit_code,
          'description', btrim(concat_ws(' ', i.brand, i.title))
                         || ' · hire, ' || v_days || ' day' || case when v_days = 1 then '' else 's' end
                         || ': ' || least(v_days,7) || ' x R' || to_char(public.hire_daily_rate_cents(l.list_price_cents)/100.0,'FM999999999990.00')
                         || case when v_days>7 then ' + ' || (v_days-7) || ' x R' || to_char(round(public.hire_daily_rate_cents(l.list_price_cents)*85/100.0)/100.0,'FM999999999990.00') else '' end,
          'qty',         1,
          'unit_cents',  public.hire_fee_cents(l.list_price_cents, v_days),
          'total_cents', public.hire_fee_cents(l.list_price_cents, v_days)
        )
        order by l.position, l.id
      ),
      count(*),
      coalesce(sum(public.hire_fee_cents(l.list_price_cents, v_days)), 0)
    into v_lines, v_count, v_subtotal
    from public.order_lines l
    join public.items i on i.id = l.item_id
    where l.order_id = p_order_id;

    v_hire := jsonb_build_object('start', v_order.hire_start, 'end', v_order.hire_end, 'days', v_days);
  else
    v_unit_total := app.unit_price_total(p_order_id);
    select
      jsonb_agg(
        jsonb_build_object(
          'code',        l.unit_code,
          'description', btrim(concat_ws(' ', i.brand, i.title)),
          'qty',         1,
          'unit_cents',  coalesce(l.agreed_price_cents,l.list_price_cents),
          'total_cents', coalesce(l.agreed_price_cents,l.list_price_cents)
        )
        order by l.position, l.id
      ),
      count(*),
      coalesce(sum(coalesce(l.agreed_price_cents,l.list_price_cents)), 0)
    into v_lines, v_count, v_subtotal
    from public.order_lines l
    join public.items i on i.id = l.item_id
    where l.order_id = p_order_id;

    v_hire := null;
  end if;

  if coalesce(v_count, 0) = 0 then
    raise exception 'There are no machines on this order to invoice.'
      using errcode = 'check_violation';
  end if;

  v_agreed     := coalesce(v_unit_total, v_order.sold_total_cents, v_subtotal);
  v_adjustment := v_agreed - v_subtotal;
  v_fee        := v_order.delivery_fee_cents;
  v_total      := v_agreed+v_fee
    +case when v_order.installation_accepted then coalesce(v_order.installation_quote_cents,0) else 0 end;
  v_received:=app.order_received_cents(p_order_id);
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'amount_cents',amount_cents,'entry_kind',entry_kind,
    'method',method,'reference',reference,'received_on',received_on,'recorded_at',recorded_at)
    order by recorded_at,id),'[]'::jsonb) into v_payments from public.order_receipts where order_id=p_order_id;
  v_charges:=jsonb_build_object('installation_cents',case when v_order.installation_accepted then coalesce(v_order.installation_quote_cents,0) else 0 end);

  if v_order.sold_total_cents is not null and v_total <> v_order.charged_total_cents then
    raise exception
      'The invoice total (%) does not match what the order says the customer pays (%). Refusing to issue.',
      v_total, v_order.charged_total_cents
      using errcode = 'check_violation';
  end if;

  v_delivery := case
    when v_order.delivery then jsonb_build_object(
      'address',   v_order.delivery_address,
      'km',        v_order.delivery_km,
      'fee_cents', v_fee
    )
    else null
  end;

  v_terms := greatest(coalesce((p_issuer ->> 'terms_days')::integer, 0), 0);

  v_document := jsonb_build_object(
    'kind',       p_kind,
    'order_code', v_order.code,
    'issuer',     p_issuer,
    'customer',   app.document_customer(v_lead),
    'lines',      v_lines,
    'hire',       v_hire,
    'note',       nullif(btrim(coalesce(v_order.notes, '')), ''),
    'subtotal_cents',   v_subtotal,
    'adjustment_cents', v_adjustment,
    'delivery',         v_delivery,
    'total_cents',      v_total,
    'charges',          v_charges,
    'payments',         v_payments,
    'deposit_cents',    v_order.plan_deposit_cents,
    'received_cents',   v_received,
    'balance_cents',    greatest(v_total-v_received,0),
    'refund_due_cents', greatest(v_received-v_total,0),
    'payment',    case
                    when v_order.status = 'paid' then jsonb_build_object(
                      'method',    v_order.payment_method,
                      'reference', v_order.payment_reference,
                      'paid_at',   v_order.paid_at
                    )
                    else null
                  end
  );

  select * into v_latest
  from public.order_invoices
  where order_id = p_order_id and kind = p_kind
  order by issued_at desc, number desc
  limit 1;

  if v_latest.id is not null
     and v_latest.total_cents = v_total
     and (v_latest.document - 'number' - 'issued_at' - 'due_at') = v_document then
    return jsonb_build_object(
      'id',          v_latest.id,
      'number',      v_latest.number,
      'kind',        p_kind,
      'total_cents', v_latest.total_cents,
      'supersedes',  null,
      'reused',      true
    );
  end if;

  v_supersedes := v_latest.id;
  v_number     := app.next_document_number(p_kind);

  v_document := v_document || jsonb_build_object(
    'number',    v_number,
    'issued_at', v_issued,
    'due_at',    case
                   when v_received>=v_total then coalesce(v_order.paid_at,v_issued)
                   when v_order.plan_final_due is not null then v_order.plan_final_due::timestamp at time zone 'Africa/Johannesburg'
                   else v_issued + make_interval(days => v_terms)
                 end
  );

  insert into public.order_invoices (order_id, kind, number, document, total_cents, supersedes, issued_by)
  values (p_order_id, p_kind, v_number, v_document, v_total, v_supersedes, (select auth.uid()))
  returning id into v_id;

  insert into public.lead_events (lead_id, kind, body, actor_id)
  values (
    v_order.lead_id,
    'note',
    v_number || ' issued for ' || v_order.code
      || ' · ' || app.rands_text(v_total)
      || case when p_kind = 'proforma' then ' · awaiting payment' else '' end,
    (select auth.uid())
  );

  return jsonb_build_object(
    'id',          v_id,
    'number',      v_number,
    'kind',        p_kind,
    'total_cents', v_total,
    'supersedes',  v_supersedes,
    'reused',      false
  );
end;
$$;

notify pgrst,'reload schema';
