-- A quote references units for identification without acquiring any stock.
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  sequence_no bigint generated always as identity unique,
  code text generated always as (
    'QUO-' || lpad(sequence_no::text, greatest(4,length(sequence_no::text)), '0')
  ) stored not null unique,
  lead_id uuid references public.leads(id) on delete set null,
  document jsonb,
  issued_at timestamptz,
  converted_order_id uuid unique references public.orders(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((document is null) = (issued_at is null))
);
create index quotes_customer_idx on public.quotes(lead_id);
create index quotes_recent_idx on public.quotes(created_at desc);

create table public.quote_lines (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  item_id uuid not null,
  item_unit_id uuid not null,
  unit_code text not null,
  description text not null,
  price_cents bigint not null check (price_cents between 0 and 9999999999),
  position integer not null,
  unique(quote_id,item_unit_id),
  unique(quote_id,position),
  foreign key(item_unit_id,item_id) references public.item_units(id,item_id)
);
create index quote_lines_unit_idx on public.quote_lines(item_unit_id,item_id);

alter table public.quotes enable row level security;
alter table public.quote_lines enable row level security;
revoke all on public.quotes, public.quote_lines from public,anon,authenticated;
grant select on public.quotes, public.quote_lines to authenticated;
create policy "staff read quotes" on public.quotes for select to authenticated using ((select app.is_staff()));
create policy "staff read quote lines" on public.quote_lines for select to authenticated using ((select app.is_staff()));

create function app.lock_quote_draft(p_quote_id uuid)
returns public.quotes language plpgsql set search_path='' as $$
declare quote public.quotes;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  select * into quote from public.quotes where id=p_quote_id for update;
  if not found or quote.issued_at is not null then raise exception 'Only a draft quote can be edited.'; end if;
  return quote;
end;
$$;
revoke all on function app.lock_quote_draft(uuid) from public,anon,authenticated;

create function public.open_quote()
returns uuid language plpgsql security definer set search_path='' as $$
declare quote_id uuid;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  insert into public.quotes default values returning id into quote_id;
  return quote_id;
end;
$$;

create function public.set_quote_customer(p_quote_id uuid, p_lead_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform app.lock_quote_draft(p_quote_id);
  if p_lead_id is not null and not exists(select 1 from public.leads where id=p_lead_id and deleted_at is null) then
    raise exception 'Choose an active customer.';
  end if;
  update public.quotes set lead_id=p_lead_id where id=p_quote_id;
end;
$$;

create function public.add_quote_units(p_quote_id uuid, p_quantity integer, p_code text default null, p_item_id uuid default null)
returns text[] language plpgsql security definer set search_path='' as $$
declare
  listing public.items;
  units uuid[];
  first_position integer;
  codes text[];
begin
  perform app.lock_quote_draft(p_quote_id);
  if p_quantity is null or p_quantity not between 1 and 10000 then raise exception 'Choose a whole quantity between 1 and 10000.'; end if;
  select * into listing from public.items
  where deleted_at is null and (case when p_item_id is not null then id=p_item_id else sku=app.normalise_item_code(split_part(p_code,'.',1)) end);
  if not found then raise exception 'No listing has that code.'; end if;
  select array_agg(u.id order by u.unit_number) into units from (
    select u.id,u.unit_number from public.item_units u
    where u.item_id=listing.id and u.retired_at is null and u.current_order_line_id is null
      and u.status not in ('sold','handed_over','reserved')
      and (p_code is null or position('.' in p_code)=0 or lower(u.code)=lower(btrim(p_code)))
      and not exists(select 1 from public.quote_lines l where l.quote_id=p_quote_id and l.item_unit_id=u.id)
    order by u.unit_number limit p_quantity
  ) u;
  if coalesce(cardinality(units),0)<p_quantity then
    raise exception '% has only % available unit(s) to add to this quote.',listing.sku,coalesce(cardinality(units),0);
  end if;
  select coalesce(max(position),0) into first_position from public.quote_lines where quote_id=p_quote_id;
  with added as (
    insert into public.quote_lines(quote_id,item_id,item_unit_id,unit_code,description,price_cents,position)
    select p_quote_id,listing.id,u.id,u.code,btrim(concat_ws(' ',listing.brand,listing.title)),
      coalesce(listing.list_price_cents,0),first_position+row_number() over (order by u.unit_number)
    from public.item_units u where u.id=any(units)
    returning unit_code,position
  ) select array_agg(unit_code order by position) into codes from added;
  return codes;
end;
$$;

create function public.change_quote_line(p_quote_id uuid, p_line_id uuid, p_cents bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform app.lock_quote_draft(p_quote_id);
  if p_cents is null then
    delete from public.quote_lines where id=p_line_id and quote_id=p_quote_id;
  else
    update public.quote_lines set price_cents=p_cents where id=p_line_id and quote_id=p_quote_id;
  end if;
  if not found then raise exception 'That unit is not on this quote.'; end if;
end;
$$;

create function public.discard_quote(p_quote_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform app.lock_quote_draft(p_quote_id);
  delete from public.quotes where id=p_quote_id;
end;
$$;

create function public.issue_quote(p_quote_id uuid,p_issuer jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare quote public.quotes; customer public.leads; lines jsonb; total bigint;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  select * into quote from public.quotes where id=p_quote_id for update;
  if not found then raise exception 'Quote not found.'; end if;
  if quote.issued_at is not null then return; end if;
  select * into customer from public.leads where id=quote.lead_id and deleted_at is null;
  if not found then raise exception 'Add a customer to this quote.'; end if;
  if p_issuer is null or coalesce(btrim(p_issuer->>'legal_name'),'')='' or coalesce(btrim(p_issuer->>'address'),'')=''
    or coalesce(p_issuer->>'registration_number','') !~ '^[0-9]{4}/[0-9]{6}/[0-9]{2}$'
    or p_issuer->>'registration_number'='0000/000000/00' or p_issuer ? 'vat_number' then
    raise exception 'Set the business details before issuing a quote.';
  end if;

  select jsonb_agg(jsonb_build_object('code',unit_code,'description',description,'qty',1,
    'unit_cents',price_cents,'total_cents',price_cents) order by position), sum(price_cents)
    into lines,total from public.quote_lines where quote_id=p_quote_id;
  if coalesce(total,0)<=0 then raise exception 'Add priced products to this quote.'; end if;

  update public.quotes set issued_at=now(),document=jsonb_build_object(
    'kind','quote','number',quote.code,'order_code',quote.code,'issued_at',now(),'due_at',null,
    'issuer',p_issuer-'bank'-'terms_days','customer',app.document_customer(customer),
    'lines',lines,'subtotal_cents',total,'adjustment_cents',0,'total_cents',total,
    'note',null,'delivery',null,'payment',null
  ) where id=p_quote_id;
end;
$$;

create function public.convert_quote(p_quote_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare quote public.quotes; order_id uuid; unavailable text;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  select * into quote from public.quotes where id=p_quote_id for update;
  if not found or quote.issued_at is null then raise exception 'Issue the quote before converting it.'; end if;
  if quote.converted_order_id is not null then return quote.converted_order_id; end if;
  if not exists(select 1 from public.leads where id=quote.lead_id and deleted_at is null) then
    raise exception 'The customer on this quote is no longer active.';
  end if;

  perform 1 from public.items i
  where exists(select 1 from public.quote_lines l where l.quote_id=p_quote_id and l.item_id=i.id)
  order by i.id for update;

  select string_agg(l.unit_code,', ' order by l.position) into unavailable
  from public.quote_lines l join public.items i on i.id=l.item_id
  join public.item_units u on u.id=l.item_unit_id
  where l.quote_id=p_quote_id and (i.deleted_at is not null or u.retired_at is not null
    or u.current_order_line_id is not null or u.status in ('sold','handed_over','reserved'));
  if unavailable is not null then raise exception 'Units no longer available: %. Choose available units on a new quote.',unavailable; end if;

  insert into public.orders(lead_id) values(quote.lead_id) returning id into order_id;
  -- The normal order-line triggers acquire these exact units and recalculate
  -- sale totals. The stock check and conversion commit or roll back together.
  insert into public.order_lines(order_id,item_id,item_unit_id,unit_code,list_price_cents,retail_price_cents,agreed_price_cents,position)
  select order_id,l.item_id,l.item_unit_id,l.unit_code,coalesce(i.list_price_cents,0),i.retail_price_cents,l.price_cents,l.position
  from public.quote_lines l join public.items i on i.id=l.item_id where l.quote_id=p_quote_id order by l.position;

  update public.quotes set converted_order_id=order_id where id=p_quote_id;
  return order_id;
end;
$$;

revoke all on function public.open_quote(),public.set_quote_customer(uuid,uuid),
  public.add_quote_units(uuid,integer,text,uuid),public.change_quote_line(uuid,uuid,bigint),
  public.discard_quote(uuid),public.issue_quote(uuid,jsonb),public.convert_quote(uuid) from public,anon;
grant execute on function public.open_quote(),public.set_quote_customer(uuid,uuid),
  public.add_quote_units(uuid,integer,text,uuid),public.change_quote_line(uuid,uuid,bigint),
  public.discard_quote(uuid),public.issue_quote(uuid,jsonb),public.convert_quote(uuid) to authenticated;
notify pgrst,'reload schema';
