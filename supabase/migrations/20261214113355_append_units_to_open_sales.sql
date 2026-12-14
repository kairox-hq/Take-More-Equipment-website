-- Staff write order lines through RPCs. A confirmed agreement may only take
-- new, explicitly priced units while it is still open. Its contents stay
-- protected against direct edits, replacements and removals.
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
    if tg_op='INSERT' and sale.status='draft' and sale.kind='sale'
      and sale.sale_plan in ('layby','reservation','asset_finance') and sale.purchase_option=sale.sale_plan
      and new.agreed_price_cents is not null
      and current_user=pg_get_userbyid((select relowner from pg_class where oid=tg_relid)) then
      return new;
    end if;
    if tg_op<>'UPDATE' or row(new.list_price_cents,new.retail_price_cents,new.position)
      is distinct from row(old.list_price_cents,old.retail_price_cents,old.position) then
      raise exception 'Items on a confirmed payment plan cannot be removed or replaced.';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

create function app.add_order_units(
  p_order_id uuid, p_code text, p_item_id uuid, p_quantity integer, p_unit_price bigint,
  p_expected_total bigint, p_expected_received bigint, p_expected_count integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  sale public.orders%rowtype;
  listing public.items%rowtype;
  unit record;
  unit_ids uuid[];
  codes text[]:='{}';
  listing_code text;
  next_position integer;
  line_count integer;
  asking numeric;
  has_unit_prices boolean;
  freeze_bundle boolean;
  is_append boolean:=p_unit_price is not null;
  received bigint;
  revised_total bigint;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  if p_quantity is null or p_quantity not between 1 and 10000 then
    raise exception 'Choose a whole quantity between 1 and 10000.';
  end if;
  -- Payments, corrections and order changes take the same order lock first.
  select * into sale from public.orders where id=p_order_id for update;
  if not is_append then
    if not found or sale.status<>'draft' or sale.plan_confirmed_at is not null then
      raise exception 'Only an open, unconfirmed order can add units.';
    end if;
  else
    if not found or sale.status<>'draft' or sale.kind<>'sale' or sale.plan_confirmed_at is null
      or sale.sale_plan is null or sale.sale_plan not in ('layby','reservation','asset_finance')
      or sale.purchase_option is distinct from sale.sale_plan then
      raise exception 'Only an open sale agreement can add items. Refresh the order.';
    end if;
    if p_unit_price not between 0 and 9999999999 then raise exception 'Enter a valid unit selling price.'; end if;
  end if;

  select count(*), coalesce(max(position),-1)+1, sum(list_price_cents), count(agreed_price_cents)>0
    into line_count,next_position,asking,has_unit_prices
    from public.order_lines where order_id=p_order_id;
  if is_append then
    received:=app.order_received_cents(p_order_id);
    if line_count=0 or sale.sold_total_cents is null or line_count is distinct from p_expected_count
      or sale.charged_total_cents is distinct from p_expected_total or received is distinct from p_expected_received then
      raise exception 'The items, total or payments changed. Refresh the order and check the balance.';
    end if;
    revised_total:=sale.charged_total_cents+p_unit_price*p_quantity;
    if revised_total<received then raise exception 'The order total cannot be less than payments already received.'; end if;
    freeze_bundle:=not has_unit_prices and sale.sold_total_cents<>asking;
  end if;

  listing_code:=app.normalise_item_code(split_part(p_code,'.',1));
  if p_item_id is not null then
    select * into listing from public.items where id=p_item_id and deleted_at is null for update;
  else
    select * into listing from public.items where sku=listing_code and deleted_at is null for update;
  end if;
  if not found then raise exception 'No listing has that code.'; end if;
  select array_agg(f.id order by f.unit_number) into unit_ids from (
    select id,unit_number from public.item_units where item_id=listing.id and retired_at is null
      and current_order_line_id is null and status not in ('sold','handed_over','reserved')
      and (p_code is null or position('.' in p_code)=0 or lower(code)=lower(btrim(p_code)))
    order by unit_number limit p_quantity for update
  ) f;
  if coalesce(cardinality(unit_ids),0)<p_quantity then
    raise exception '% has only % available unit(s). Choose a smaller quantity or refresh.',listing.sku,coalesce(cardinality(unit_ids),0);
  end if;

  if is_append then
    -- If there was a bundle price, lock in the original shares before the new
    -- units can affect the split. The last original line absorbs the cents.
    -- One statement lets the existing AFTER triggers see every line, so they
    -- revise the total and document once, using the finished unit prices.
    with shares as (
      select id, row_number() over (order by position,id) as line_number,
        case when asking>0 then div(sale.sold_total_cents::numeric*list_price_cents,asking)
          else sale.sold_total_cents/line_count end as cents
      from public.order_lines where order_id=p_order_id and freeze_bundle
    ), prices as (
      select id, cents + case when line_number=line_count
        then sale.sold_total_cents-sum(cents) over () else 0 end as cents
      from shares
    ), frozen as (
      update public.order_lines l set agreed_price_cents=prices.cents::bigint
      from prices where l.id=prices.id returning l.id
    ), added as (
      insert into public.order_lines(order_id,item_id,item_unit_id,unit_code,list_price_cents,retail_price_cents,position,agreed_price_cents)
      select p_order_id,listing.id,u.id,u.code,coalesce(listing.list_price_cents,0),listing.retail_price_cents,
        next_position-1+row_number() over (order by u.unit_number),p_unit_price
      from public.item_units u where u.id=any(unit_ids) returning unit_code,position
    )
    select array_agg(unit_code order by position) into codes from added;

    if (select charged_total_cents from public.orders where id=p_order_id) is distinct from revised_total then
      raise exception 'The new order total does not match the selected prices. Refresh and try again.';
    end if;
    insert into public.activity_log(actor_id,entity,entity_id,action,summary,before,after)
    values ((select auth.uid()),'order',sale.id,'updated',sale.code || ' · Added ' || array_to_string(codes,', '),
      jsonb_build_object('total_cents',sale.charged_total_cents),
      jsonb_build_object('total_cents',revised_total,'units',to_jsonb(codes),'unit_price_cents',p_unit_price));
  else
    -- Preserve the unconfirmed order's existing draft and proforma behavior.
    for unit in select id,code from public.item_units where id=any(unit_ids) order by unit_number loop
      insert into public.order_lines(order_id,item_id,item_unit_id,unit_code,list_price_cents,retail_price_cents,position)
      values(p_order_id,listing.id,unit.id,unit.code,coalesce(listing.list_price_cents,0),listing.retail_price_cents,next_position);
      codes:=codes||unit.code;
      next_position:=next_position+1;
    end loop;
  end if;
  return jsonb_build_object('item_id',listing.id,'sku',listing.sku,'title',listing.title,'units',to_jsonb(codes),'quantity',p_quantity);
end $$;
revoke all on function app.add_order_units(uuid,text,uuid,integer,bigint,bigint,bigint,integer) from public,anon;
grant execute on function app.add_order_units(uuid,text,uuid,integer,bigint,bigint,bigint,integer) to authenticated;

create or replace function public.add_order_line(
  p_order_id uuid,p_code text default null,p_item_id uuid default null,p_quantity integer default 1
) returns jsonb language sql security invoker set search_path='' as $$
  select app.add_order_units(p_order_id,p_code,p_item_id,p_quantity,null,null,null,null)
$$;

create function public.append_order_units(
  p_order_id uuid, p_quantity integer, p_unit_price bigint, p_expected_total bigint,
  p_expected_received bigint, p_expected_count integer, p_code text default null, p_item_id uuid default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if p_unit_price is null then raise exception 'Enter a valid unit selling price.'; end if;
  return app.add_order_units(p_order_id,p_code,p_item_id,p_quantity,p_unit_price,
    p_expected_total,p_expected_received,p_expected_count);
end;
$$;
revoke all on function public.append_order_units(uuid,integer,bigint,bigint,bigint,integer,text,uuid) from public,anon;
grant execute on function public.append_order_units(uuid,integer,bigint,bigint,bigint,integer,text,uuid) to authenticated;

notify pgrst,'reload schema';
