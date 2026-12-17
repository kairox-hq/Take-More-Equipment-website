-- Allow the owning RPC to release a line on an open agreement. Staff still
-- have no direct write grants on order_lines, and closed plans stay guarded.
create or replace function app.guard_plan_lines() returns trigger
language plpgsql security invoker set search_path='' as $$
declare sale public.orders%rowtype;
begin
  select * into sale from public.orders
    where id=case when tg_op='INSERT' then new.order_id else old.order_id end
    for update;
  if tg_op='UPDATE' and row(new.order_id,new.item_id,new.item_unit_id,new.unit_code)
    is distinct from row(old.order_id,old.item_id,old.item_unit_id,old.unit_code) then
    raise exception 'An assigned unit cannot be replaced. Remove it and add an available unit.';
  end if;
  if sale.plan_confirmed_at is not null then
    if sale.status='draft' and sale.kind='sale'
      and sale.sale_plan in ('layby','reservation','asset_finance') and sale.purchase_option=sale.sale_plan
      and current_user=pg_get_userbyid((select relowner from pg_class where oid=tg_relid)) then
      if tg_op='INSERT' and new.agreed_price_cents is not null then return new; end if;
      if tg_op='DELETE' then return old; end if;
    end if;
    if tg_op<>'UPDATE' or row(new.list_price_cents,new.retail_price_cents,new.position)
      is distinct from row(old.list_price_cents,old.retail_price_cents,old.position) then
      raise exception 'Items on a confirmed payment plan cannot be removed or replaced directly.';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

create function app.release_sale_unit(
  p_order_id uuid, p_line_id uuid, p_expected_total bigint, p_expected_received bigint,
  p_expected_price bigint, p_expected_count integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  sale public.orders%rowtype;
  selected public.order_lines%rowtype;
  listing public.items%rowtype;
  payment public.order_receipts%rowtype;
  line_count integer;
  asking numeric;
  goods bigint;
  charges bigint;
  received bigint;
  unit_price bigint;
  revised_goods bigint;
  revised_total bigint;
  prices jsonb;
  will_close boolean;
  closed_items jsonb := '[]';
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;

  -- Freeze the snapshot before looking at prices or receipts. Payment, price
  -- correction, addition and cancellation all take this same order lock.
  select * into sale from public.orders where id=p_order_id for update;
  if not found or sale.kind<>'sale' or sale.status<>'draft' or (sale.plan_confirmed_at is not null
      and (sale.sale_plan is null or sale.sale_plan not in ('layby','reservation','asset_finance')
        or sale.purchase_option is distinct from sale.sale_plan)) then
    raise exception 'Only an open sale can release items. Refresh the order.';
  end if;
  select * into selected from public.order_lines where id=p_line_id and order_id=p_order_id;
  if not found then raise exception 'That unit is no longer on this order. Refresh the order.'; end if;

  select count(*),sum(list_price_cents),sum(coalesce(agreed_price_cents,list_price_cents))
    into line_count,asking,goods from public.order_lines where order_id=p_order_id;
  goods:=coalesce(sale.sold_total_cents,goods);
  charges:=sale.charged_total_cents-coalesce(sale.sold_total_cents,0);
  received:=app.order_received_cents(p_order_id);
  if goods+charges is distinct from p_expected_total or received is distinct from p_expected_received
    or line_count is distinct from p_expected_count then
    raise exception 'The items, total or payments changed. Refresh the order and check the balance.';
  end if;
  if line_count=1 and (sale.plan_confirmed_at is not null or sale.sold_by is not null
    or exists(select 1 from public.order_receipts where order_id=p_order_id)) then
    raise exception 'Cancel the order to release its last unit and keep the agreement and payment history.';
  end if;

  unit_price:=coalesce(selected.agreed_price_cents,selected.list_price_cents);
  if goods<>asking and app.unit_price_total(p_order_id) is null then
    -- Match the counter's bundle split. Freeze the other units' original share,
    -- including any remainder cents on the last original line.
    with shares as (
      select id,row_number() over (order by position,id) as line_number,
        case when asking>0 then div(goods::numeric*list_price_cents,asking)::bigint
          else goods/line_count end as cents
      from public.order_lines where order_id=p_order_id
    ), allocated as (
      select id,cents + case when line_number=line_count then goods-sum(cents) over () else 0 end as cents
      from shares
    )
    select jsonb_object_agg(id,cents) into prices from allocated;
    unit_price:=(prices->>selected.id::text)::bigint;
  end if;
  if unit_price is distinct from p_expected_price then
    raise exception 'The unit price changed. Refresh the order and check the price.';
  end if;

  revised_goods:=goods-unit_price;
  revised_total:=revised_goods+charges;
  if revised_total<received then
    raise exception 'The new total would be below the payments already received.';
  end if;
  if sale.plan_confirmed_at is not null and revised_goods<=0 then
    raise exception 'The remaining products on a confirmed agreement must have a positive total.';
  end if;
  will_close:=sale.plan_confirmed_at is not null and revised_total=received;

  -- Acquire listing locks in the same order as checkout when the release
  -- will also finalize the remaining units.
  if will_close then
    perform app.refuse_unsellable_lines(p_order_id);
  else
    perform 1 from public.items where id=selected.item_id for update;
    perform 1 from public.item_units where id=selected.item_unit_id
      and current_order_line_id=selected.id and retired_at is null and status not in ('sold','handed_over') for update;
    if not found then raise exception 'This unit is no longer held by the order. Refresh and check the stock.'; end if;
  end if;

  -- A single statement lets the existing triggers see the finished set of
  -- lines, and issue a single revision of any document already on the order.
  with frozen as (
    update public.order_lines l set agreed_price_cents=p.cents::bigint
    from jsonb_each_text(prices) as p(id,cents)
    where l.id=p.id::uuid and l.id<>selected.id and l.order_id=p_order_id
  )
  delete from public.order_lines where id=selected.id and order_id=p_order_id;

  if line_count=1 and sale.sold_total_cents is not null then
    -- A draft with no goods has no negotiated price to carry into its next line.
    update public.orders set sold_total_cents=null where id=p_order_id;
  end if;
  select * into sale from public.orders where id=p_order_id;
  if (coalesce(sale.sold_total_cents,
      (select coalesce(sum(list_price_cents),0) from public.order_lines where order_id=p_order_id))
      + sale.charged_total_cents-coalesce(sale.sold_total_cents,0)) is distinct from revised_total then
    raise exception 'The new order total could not be confirmed. Refresh and try again.';
  end if;

  if will_close then
    select * into payment from public.order_receipts where order_id=p_order_id and entry_kind='payment'
      order by received_on desc,recorded_at desc,id desc limit 1;
    closed_items:=public.confirm_order_paid(p_order_id,sale.sold_total_cents,payment.method,payment.reference)->'items';
  end if;

  insert into public.activity_log(actor_id,entity,entity_id,action,summary,before,after)
  values ((select auth.uid()),'order',p_order_id,'updated',sale.code || ' · Released ' || selected.unit_code,
    jsonb_build_object('total_cents',goods+charges),
    jsonb_build_object('total_cents',revised_total,'unit',selected.unit_code,'unit_price_cents',unit_price));

  select * into listing from public.items where id=selected.item_id;
  return jsonb_build_object('item_id',listing.id,'status',listing.status,'unit_code',selected.unit_code,
    'paid_item_ids',closed_items);
end $$;
revoke all on function app.release_sale_unit(uuid,uuid,bigint,bigint,bigint,integer) from public,anon;
grant execute on function app.release_sale_unit(uuid,uuid,bigint,bigint,bigint,integer) to authenticated;

create function public.release_sale_unit(
  p_order_id uuid, p_line_id uuid, p_expected_total bigint, p_expected_received bigint,
  p_expected_price bigint, p_expected_count integer
) returns jsonb language sql security invoker set search_path='' as $$
  select app.release_sale_unit(p_order_id,p_line_id,p_expected_total,p_expected_received,p_expected_price,p_expected_count)
$$;
revoke all on function public.release_sale_unit(uuid,uuid,bigint,bigint,bigint,integer) from public,anon;
grant execute on function public.release_sale_unit(uuid,uuid,bigint,bigint,bigint,integer) to authenticated;

-- Older clients and the hire screen still have the draft-only action. A
-- reopened sale with a payment history needs the reviewed balance above.
create or replace function public.remove_order_line(p_order_id uuid,p_item_id uuid,p_line_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders%rowtype; i public.items%rowtype; line_id uuid;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  select * into o from public.orders where id=p_order_id for update;
  if not found or o.status<>'draft' or o.plan_confirmed_at is not null then
    raise exception 'Only an open, unconfirmed order can remove units.';
  end if;
  if o.kind='sale' and (o.sold_by is not null or exists(select 1 from public.order_receipts where order_id=p_order_id)) then
    raise exception 'Orders with payment history need a balance check. Refresh the sales screen to release this unit.';
  end if;
  perform 1 from public.items where id=p_item_id for update;
  select id into line_id from public.order_lines where order_id=p_order_id and item_id=p_item_id and (p_line_id is null or id=p_line_id)
    order by position,id limit 1;
  delete from public.order_lines where id=line_id;
  if not found then raise exception 'That unit is not on this order.'; end if;
  select * into i from public.items where id=p_item_id;
  return jsonb_build_object('code',o.code,'item_id',i.id,'sku',i.sku,'status',i.status);
end $$;

notify pgrst,'reload schema';
