-- Private acquisitions use the existing physical units and order history.
create table public.purchase_access (
  user_id uuid primary key references public.staff_profiles(user_id) on delete cascade,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now()
);

create function app.can_access_purchases() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_owner() or (
    app.is_staff() and exists (
      select 1 from public.purchase_access where user_id = (select auth.uid())
    )
  )
$$;

create function app.require_purchase_access() returns void
language plpgsql stable set search_path = '' as $$
begin
  if not app.can_access_purchases() then
    raise exception using errcode = '42501', message = 'Purchases access required.';
  end if;
end
$$;

create function public.can_access_purchases() returns boolean
language sql stable security invoker set search_path = '' as $$
  select app.can_access_purchases()
$$;

create table public.purchase_sellers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(btrim(full_name)) between 2 and 180),
  document_type text not null check (document_type in ('id', 'passport')),
  issuing_country text not null check (issuing_country ~ '^[A-Z]{2}$'),
  document_number text not null check (length(btrim(document_number)) between 3 and 50),
  document_key text generated always as (upper(regexp_replace(document_number, '[^a-zA-Z0-9]', '', 'g'))) stored,
  address text not null check (length(btrim(address)) between 5 and 500),
  telephone text not null check (length(btrim(telephone)) between 7 and 40 and telephone ~ '[0-9]'),
  email text check (length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (length(document_key) >= 3),
  unique (document_type, issuing_country, document_key)
);

create table app.purchase_counter (
  singleton boolean primary key default true check (singleton),
  last_number bigint not null check (last_number >= 2)
);
insert into app.purchase_counter(last_number) values (2);
revoke all on app.purchase_counter from public, anon, authenticated;

create table public.purchases (
  id uuid primary key,
  number bigint not null unique check (number >= 3),
  purchase_number text generated always as (
    'P' || lpad(number::text, greatest(4, length(number::text)), '0')
  ) stored unique,
  seller_id uuid not null references public.purchase_sellers(id),
  seller_snapshot jsonb not null,
  purchased_at timestamptz not null,
  staff_id uuid references public.staff_profiles(user_id) on delete set null,
  staff_name text not null check (length(btrim(staff_name)) between 1 and 180),
  identity_check text not null check (identity_check in ('original_id', 'original_passport', 'historical_record')),
  paper_reference text check (length(paper_reference) between 1 and 100),
  price_cents bigint not null check (price_cents between 0 and 99999999999),
  paid_cents bigint not null default 0 check (paid_cents between 0 and price_cents),
  balance_cents bigint generated always as (price_cents - paid_cents) stored,
  void_reason text check (length(btrim(void_reason)) between 3 and 400),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index purchases_paper_reference_idx on public.purchases (upper(paper_reference)) where paper_reference is not null;
create index purchases_seller_idx on public.purchases (seller_id, purchased_at desc);
create index purchases_date_idx on public.purchases (purchased_at desc, id);

create table public.purchase_payments (
  id uuid primary key,
  purchase_id uuid not null references public.purchases(id),
  paid_at timestamptz not null check (isfinite(paid_at)),
  amount_cents bigint not null check (amount_cents between 1 and 99999999999),
  method text not null check (method in ('cash', 'eft', 'card', 'other')),
  reference text check (length(reference) between 1 and 160),
  void_reason text check (length(btrim(void_reason)) between 3 and 400),
  recorded_by uuid references auth.users(id) on delete set null default auth.uid(),
  recorded_at timestamptz not null default now()
);
create index purchase_payments_batch_idx on public.purchase_payments(purchase_id, paid_at, id);

create table public.purchase_lines (
  id uuid primary key,
  purchase_id uuid not null references public.purchases(id),
  item_id uuid not null references public.items(id),
  stock_code text not null,
  posts_to_stock boolean not null default false,
  paper_item_number text check (length(paper_item_number) between 1 and 80),
  description text not null check (length(btrim(description)) between 2 and 1200),
  brand text check (length(brand) <= 160),
  model text check (length(model) <= 160),
  identifying_features text not null check (length(btrim(identifying_features)) between 2 and 400),
  condition text not null check (length(btrim(condition)) between 1 and 200),
  quantity integer not null check (quantity between 1 and 10000),
  price_cents bigint check (price_cents between 0 and 99999999999),
  transport_cents bigint not null default 0 check (transport_cents between 0 and 99999999999),
  cleaning_cents bigint not null default 0 check (cleaning_cents between 0 and 99999999999),
  repairs_cents bigint not null default 0 check (repairs_cents between 0 and 99999999999),
  repairs_note text check (length(repairs_note) between 1 and 400),
  other_cents bigint not null default 0 check (other_cents between 0 and 99999999999),
  other_note text check (length(other_note) between 1 and 400),
  separate_costs_cents bigint generated always as (transport_cents + cleaning_cents + repairs_cents + other_cents) stored,
  total_cost_cents bigint generated always as (
    price_cents + transport_cents + cleaning_cents + repairs_cents + other_cents
  ) stored,
  void_reason text check (length(btrim(void_reason)) between 3 and 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (repairs_cents = 0 or repairs_note is not null),
  check (other_cents = 0 or other_note is not null),
  unique (id, purchase_id),
  unique (id, item_id)
);
create index purchase_lines_batch_idx on public.purchase_lines(purchase_id, created_at, id);
create index purchase_lines_stock_idx on public.purchase_lines(item_id);

-- Acquisitions creating new stock supply one managed total to the existing
-- margin ledger. Linking historical stock leaves all its existing costs alone.
alter table public.item_costs add column purchase_line_id uuid unique references public.purchase_lines(id);
create policy purchase_costs_manual_insert on public.item_costs as restrictive for insert to authenticated
  with check (purchase_line_id is null);
create policy purchase_costs_manual_update on public.item_costs as restrictive for update to authenticated
  using (purchase_line_id is null) with check (purchase_line_id is null);
create policy purchase_costs_manual_delete on public.item_costs as restrictive for delete to authenticated
  using (purchase_line_id is null);

create function app.sync_purchase_stock_cost() returns trigger
language plpgsql security definer set search_path = '' as $$
declare total bigint := coalesce(new.price_cents, 0) + new.separate_costs_cents;
begin
  if not new.posts_to_stock then return null; end if;
  if new.void_reason is not null or total = 0 then
    delete from public.item_costs where purchase_line_id = new.id;
  else
    insert into public.item_costs(item_id, kind, amount_cents, note, created_by, purchase_line_id)
    values (new.item_id, 'other', total, 'Private purchase costs', auth.uid(), new.id)
    on conflict (purchase_line_id) do update set amount_cents = excluded.amount_cents;
  end if;
  return null;
end
$$;
create trigger sync_purchase_stock_cost after insert or update of price_cents, transport_cents, cleaning_cents,
  repairs_cents, other_cents, void_reason on public.purchase_lines
  for each row execute function app.sync_purchase_stock_cost();
revoke all on function app.sync_purchase_stock_cost() from public, anon, authenticated;

-- The legacy fixed-cost setter replaces its own entries by kind.
create or replace function public.set_item_cost(p_item_id uuid, p_kind public.cost_kind, p_amount_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_staff() then
    raise exception 'Not permitted' using errcode = 'insufficient_privilege';
  end if;
  delete from public.item_costs where item_id = p_item_id and kind = p_kind and purchase_line_id is null;
  if p_amount_cents is not null and p_amount_cents > 0 then
    insert into public.item_costs (item_id, kind, amount_cents, created_by)
    values (p_item_id, p_kind, p_amount_cents, (select auth.uid()));
  end if;
end
$$;

create table public.purchase_units (
  line_id uuid not null,
  unit_id uuid not null,
  item_id uuid not null,
  purchase_id uuid not null,
  unit_code text not null,
  released_at timestamptz,
  disposed_at timestamptz,
  disposal_details text check (length(btrim(disposal_details)) between 3 and 1000),
  disposal_staff text check (length(btrim(disposal_staff)) between 1 and 180),
  disposal_recipient jsonb,
  disposal_sold_at timestamptz,
  primary key (line_id, unit_id),
  foreign key (line_id, purchase_id) references public.purchase_lines(id, purchase_id),
  foreign key (line_id, item_id) references public.purchase_lines(id, item_id),
  foreign key (unit_id, item_id) references public.item_units(id, item_id),
  check ((disposed_at is null) = (disposal_details is null))
);
create unique index purchase_units_active_idx on public.purchase_units(unit_id) where released_at is null;
create index purchase_units_batch_idx on public.purchase_units(purchase_id, line_id);
create index purchase_units_unit_code_idx on public.purchase_units(unit_code);

create table public.purchase_forms (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id),
  revision integer not null check (revision > 0),
  snapshot jsonb not null,
  issued_by uuid references auth.users(id) on delete set null default auth.uid(),
  issued_at timestamptz not null default now(),
  unique (purchase_id, revision)
);

create table public.purchase_audit (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid,
  seller_id uuid,
  entity text not null,
  action text not null,
  actor_id uuid,
  actor_name text,
  before_state jsonb,
  after_state jsonb,
  happened_at timestamptz not null default clock_timestamp()
);
create index purchase_audit_purchase_idx on public.purchase_audit(purchase_id, happened_at desc);
create index purchase_audit_seller_idx on public.purchase_audit(seller_id, happened_at desc);

create function app.audit_purchase_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  prior jsonb;
  current_row jsonb;
  row_data jsonb;
begin
  if tg_op <> 'INSERT' then prior := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then current_row := to_jsonb(new); end if;
  if prior = current_row then return new; end if;
  row_data := coalesce(current_row, prior);

  insert into public.purchase_audit(purchase_id, seller_id, entity, action, actor_id, actor_name, before_state, after_state)
  values (
    case when tg_table_name = 'purchases' then (row_data->>'id')::uuid else (row_data->>'purchase_id')::uuid end,
    case when tg_table_name = 'purchase_sellers' then (row_data->>'id')::uuid else (row_data->>'seller_id')::uuid end,
    tg_table_name, lower(tg_op), auth.uid(),
    (select full_name from public.staff_profiles where user_id = (select auth.uid())),
    prior, current_row
  );
  return null;
end
$$;

create function app.touch_purchase_row() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old is distinct from new then new.updated_at := clock_timestamp(); end if;
  return new;
end
$$;

do $$
declare relation text;
begin
  foreach relation in array array[
    'purchase_access', 'purchase_sellers', 'purchases', 'purchase_payments',
    'purchase_lines', 'purchase_units', 'purchase_forms', 'purchase_audit'
  ] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated', relation);
    execute format('grant select on public.%I to authenticated', relation);
    if relation = 'purchase_access' then
      execute 'create policy purchase_owners_read on public.purchase_access for select to authenticated using ((select app.is_owner()))';
    else
      execute format('create policy purchase_staff_read on public.%I for select to authenticated using ((select app.can_access_purchases()))', relation);
    end if;
    if relation <> 'purchase_audit' then
      execute format('create trigger purchase_history after insert or update or delete on public.%I
        for each row execute function app.audit_purchase_change()', relation);
    end if;
  end loop;
end
$$;

create trigger purchase_seller_updated_at before update on public.purchase_sellers
  for each row execute function app.touch_purchase_row();
create trigger purchase_updated_at before update on public.purchases
  for each row execute function app.touch_purchase_row();
create trigger purchase_line_updated_at before update on public.purchase_lines
  for each row execute function app.touch_purchase_row();

create policy purchase_seller_add on public.purchase_sellers for insert to authenticated
  with check ((select app.can_access_purchases()));
create policy purchase_seller_edit on public.purchase_sellers for update to authenticated
  using ((select app.can_access_purchases())) with check ((select app.can_access_purchases()));
grant insert (full_name, document_type, issuing_country, document_number, address, telephone, email),
  update (full_name, document_type, issuing_country, document_number, address, telephone, email)
  on public.purchase_sellers to authenticated;

create function app.set_purchase_access(p_user_id uuid, p_allow boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_owner() then raise exception using errcode = '42501', message = 'Owners only.'; end if;
  if p_allow then
    if not exists (
      select 1 from public.staff_profiles
      where user_id = p_user_id and active and approved_at is not null and role <> 'owner'
    ) then
      raise exception 'Choose an active team member.';
    end if;
    insert into public.purchase_access(user_id, granted_by) values (p_user_id, auth.uid())
      on conflict (user_id) do nothing;
  else
    delete from public.purchase_access where user_id = p_user_id;
  end if;
end
$$;

-- This lock serialises changes to a batch and prevents new entries on a voided batch.
create function app.lock_purchase(p_purchase_id uuid) returns public.purchases
language plpgsql security definer set search_path = '' as $$
declare batch public.purchases;
begin
  perform app.require_purchase_access();
  select * into batch from public.purchases where id = p_purchase_id for update;
  if not found then raise exception 'Purchase not found.'; end if;
  if batch.void_reason is not null then raise exception 'This purchase has been voided.'; end if;
  return batch;
end
$$;

create function app.purchase_seller_snapshot(p_seller_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'full_name', full_name, 'address', address, 'telephone', telephone, 'email', email,
    'document_type', document_type, 'document_number', document_number, 'issuing_country', issuing_country
  ) from public.purchase_sellers where id = p_seller_id
$$;

create function app.purchase_payment(p_request_id uuid, p_purchase_id uuid, p_data jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  batch public.purchases;
  payment public.purchase_payments;
  amount bigint;
begin
  batch := app.lock_purchase(p_purchase_id);
  select * into payment from public.purchase_payments where id = p_request_id;
  if found then
    if payment.purchase_id <> p_purchase_id then raise exception 'Invalid payment request.'; end if;
    return payment.id;
  end if;
  amount := (p_data->>'amount_cents')::bigint;
  if amount is null or amount < 1 then raise exception 'Enter a payment greater than zero.'; end if;
  if amount > batch.balance_cents then raise exception 'Payment exceeds the outstanding balance.'; end if;

  insert into public.purchase_payments(id, purchase_id, paid_at, amount_cents, method, reference)
  values (p_request_id, batch.id, (p_data->>'paid_at')::timestamptz, amount, p_data->>'method', nullif(btrim(p_data->>'reference'), ''));
  update public.purchases set paid_cents = paid_cents + amount where id = batch.id;
  return p_request_id;
end
$$;

create function app.save_purchase(p_request_id uuid, p_data jsonb, p_edit boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  batch public.purchases;
  seller uuid := (p_data->>'seller_id')::uuid;
  seller_details jsonb;
  staff uuid := (p_data->>'staff_id')::uuid;
  staff_label text;
  price bigint := (p_data->>'price_cents')::bigint;
  bought_at timestamptz := (p_data->>'purchased_at')::timestamptz;
  paper text := nullif(btrim(p_data->>'paper_reference'), '');
  verification text := p_data->>'identity_check';
  assigned_number bigint;
begin
  perform app.require_purchase_access();
  if p_request_id is null then raise exception 'Invalid purchase request.'; end if;
  if p_edit then
    batch := app.lock_purchase(p_request_id);
  else
    -- Lock the transaction's request key before checking for a committed retry.
    -- The counter increment and the record insert roll back together.
    perform pg_advisory_xact_lock(hashtext('private-purchase'), hashtext(p_request_id::text));
    if exists (select 1 from public.purchases where id = p_request_id and created_by = auth.uid()) then return p_request_id; end if;
  end if;

  if p_edit and batch.seller_id = seller and not coalesce((p_data->>'refresh_seller')::boolean, false) then
    seller_details := batch.seller_snapshot;
  else
    seller_details := app.purchase_seller_snapshot(seller);
  end if;
  if seller_details is null then raise exception 'Choose a seller.'; end if;

  select full_name into staff_label from public.staff_profiles where user_id = staff and approved_at is not null;
  if staff_label is null and staff is null then staff_label := nullif(btrim(p_data->>'staff_name'), ''); end if;
  if staff_label is null then raise exception 'Enter the staff member who handled the purchase.'; end if;
  if price is null or bought_at is null or not isfinite(bought_at) then
    raise exception 'Enter the purchase date, time and price.';
  end if;
  if verification in ('original_id', 'original_passport') and
     verification <> ('original_' || (seller_details->>'document_type')) then
    raise exception 'The identity check must match the seller document type.';
  end if;

  if p_edit then
    if price < batch.paid_cents then raise exception 'Price is below the amount already paid.'; end if;
    update public.purchases
    set seller_id = seller, seller_snapshot = seller_details, purchased_at = bought_at,
        staff_id = staff, staff_name = staff_label, price_cents = price,
        paper_reference = paper, identity_check = verification
    where id = batch.id;
  else
    update app.purchase_counter set last_number = last_number + 1 where singleton returning last_number into assigned_number;
    insert into public.purchases(id, number, seller_id, seller_snapshot, purchased_at, staff_id, staff_name,
      identity_check, price_cents, paper_reference)
    values (p_request_id, assigned_number, seller, seller_details, bought_at, staff, staff_label,
      verification, price, paper);

    if coalesce((p_data->>'initial_paid_cents')::bigint, 0) > 0 then
      perform app.purchase_payment(p_request_id, p_request_id,
        jsonb_build_object('amount_cents', p_data->'initial_paid_cents', 'method', p_data->'initial_method',
          'reference', p_data->'initial_reference', 'paid_at', bought_at));
    end if;
  end if;
  return p_request_id;
end
$$;

create function app.reverse_purchase_payment(p_purchase_id uuid, p_payment_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare amount bigint;
begin
  perform app.lock_purchase(p_purchase_id);
  if coalesce(length(btrim(p_reason)), 0) < 3 then raise exception 'Enter a correction reason.'; end if;
  update public.purchase_payments set void_reason = btrim(p_reason)
    where id = p_payment_id and purchase_id = p_purchase_id and void_reason is null
    returning amount_cents into amount;
  if found then update public.purchases set paid_cents = paid_cents - amount where id = p_purchase_id; end if;
end
$$;

-- A physical unit can be owned stock or held on consignment.
create function app.prevent_purchase_consignment_overlap() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.consignment_batch_id is not null and exists (
    select 1 from public.purchase_units where unit_id = new.id and released_at is null
  ) then
    raise exception 'A purchased unit cannot be placed on consignment.';
  end if;
  return new;
end
$$;
create trigger prevent_purchase_consignment_overlap before update of consignment_batch_id on public.item_units
  for each row execute function app.prevent_purchase_consignment_overlap();

create function app.save_purchase_line(p_request_id uuid, p_purchase_id uuid, p_data jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  batch public.purchases;
  line public.purchase_lines;
  item public.items;
  stock_id uuid := (p_data->>'item_id')::uuid;
  selected_units uuid[];
  unit_count integer;
  quantity integer;
  details text := btrim(p_data->>'description');
  item_brand text := nullif(btrim(p_data->>'brand'), '');
  item_model text := nullif(btrim(p_data->>'model'), '');
begin
  batch := app.lock_purchase(p_purchase_id);
  select * into line from public.purchase_lines where id = p_request_id;
  if found and line.purchase_id <> batch.id then raise exception 'Invalid item request.'; end if;
  if line.void_reason is not null then raise exception 'This item link has been removed.'; end if;

  if line.id is null then
    if stock_id is null then
      quantity := (p_data->>'quantity')::integer;
      if quantity is null or quantity not between 1 and 10000 then raise exception 'Enter a valid quantity.'; end if;
      if coalesce(p_data->>'segment', '') not in ('homestaging', 'industrial-kitchen') then
        raise exception 'Choose the stock collection.';
      end if;
      insert into public.items(title, brand, model, description, stock_quantity, specs, arrived_at)
      values (left(details, 180), item_brand, item_model, details, quantity,
        jsonb_build_object('segments', jsonb_build_array(p_data->>'segment')),
        (batch.purchased_at at time zone 'Africa/Johannesburg')::date)
      returning * into item;
      select array_agg(u.id order by u.unit_number) into selected_units from public.item_units u where u.item_id = item.id;
    else
      select * into item from public.items where id = stock_id and deleted_at is null for update;
      if not found then raise exception 'Stock item not found.'; end if;
      select array_agg(unit_id) into selected_units
        from (select distinct value::uuid as unit_id from jsonb_array_elements_text(p_data->'unit_ids')) selection;
    end if;

    quantity := coalesce(cardinality(selected_units), 0);
    if quantity = 0 then raise exception 'Select the physical units to link.'; end if;
    perform 1 from public.item_units where id = any(selected_units) order by id for update;
    select count(*) into unit_count from public.item_units
    where id = any(selected_units) and item_id = item.id and retired_at is null and consignment_batch_id is null;
    if unit_count <> quantity then raise exception 'One or more units are unavailable for this purchase.'; end if;
    if exists (select 1 from public.purchase_units where unit_id = any(selected_units) and released_at is null) then
      raise exception 'A selected unit already belongs to a purchase.';
    end if;

    insert into public.purchase_lines(id, purchase_id, item_id, stock_code, posts_to_stock, paper_item_number, description, brand, model,
      identifying_features, condition, quantity, price_cents, transport_cents, cleaning_cents, repairs_cents,
      repairs_note, other_cents, other_note)
    values (p_request_id, batch.id, item.id, item.sku, stock_id is null, nullif(btrim(p_data->>'paper_item_number'), ''), details,
      item_brand, item_model, btrim(p_data->>'identifying_features'), btrim(p_data->>'condition'), quantity,
      (p_data->>'price_cents')::bigint, coalesce((p_data->>'transport_cents')::bigint, 0),
      coalesce((p_data->>'cleaning_cents')::bigint, 0), coalesce((p_data->>'repairs_cents')::bigint, 0),
      nullif(btrim(p_data->>'repairs_note'), ''), coalesce((p_data->>'other_cents')::bigint, 0),
      nullif(btrim(p_data->>'other_note'), ''));

    insert into public.purchase_units(line_id, unit_id, item_id, purchase_id, unit_code)
    select p_request_id, u.id, u.item_id, batch.id, u.code
    from public.item_units u where u.id = any(selected_units);
  elsif coalesce((p_data->>'edit')::boolean, false) then
    update public.purchase_lines
    set paper_item_number = nullif(btrim(p_data->>'paper_item_number'), ''), description = details,
        brand = item_brand, model = item_model,
        identifying_features = btrim(p_data->>'identifying_features'), condition = btrim(p_data->>'condition'),
        price_cents = (p_data->>'price_cents')::bigint, transport_cents = coalesce((p_data->>'transport_cents')::bigint, 0),
        cleaning_cents = coalesce((p_data->>'cleaning_cents')::bigint, 0), repairs_cents = coalesce((p_data->>'repairs_cents')::bigint, 0),
        repairs_note = nullif(btrim(p_data->>'repairs_note'), ''), other_cents = coalesce((p_data->>'other_cents')::bigint, 0),
        other_note = nullif(btrim(p_data->>'other_note'), '')
    where id = line.id;
  end if;
  return p_request_id;
end
$$;

create function app.remove_purchase_line(p_purchase_id uuid, p_line_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.lock_purchase(p_purchase_id);
  if coalesce(length(btrim(p_reason)), 0) < 3 then raise exception 'Enter a correction reason.'; end if;
  update public.purchase_lines set void_reason = btrim(p_reason)
  where id = p_line_id and purchase_id = p_purchase_id and void_reason is null;
  if found then
    update public.purchase_units set released_at = now() where line_id = p_line_id and released_at is null;
  end if;
end
$$;

create function app.void_purchase(p_purchase_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare batch public.purchases;
begin
  batch := app.lock_purchase(p_purchase_id);
  if batch.paid_cents > 0 then raise exception 'Reverse recorded payments before voiding this purchase.'; end if;
  if coalesce(length(btrim(p_reason)), 0) < 3 then raise exception 'Enter a correction reason.'; end if;
  update public.purchases set void_reason = btrim(p_reason) where id = batch.id;
  update public.purchase_lines set void_reason = btrim(p_reason) where purchase_id = batch.id and void_reason is null;
  update public.purchase_units set released_at = now() where purchase_id = batch.id and released_at is null;
end
$$;

create function app.record_purchase_disposal(
  p_purchase_id uuid, p_line_id uuid, p_unit_id uuid, p_at timestamptz, p_details text, p_recipient jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare stock public.item_units;
declare staff_label text := nullif(btrim(p_recipient->>'staff'), '');
declare recipient jsonb;
begin
  perform app.lock_purchase(p_purchase_id);
  select u.* into stock
  from public.item_units u join public.purchase_units pu on pu.unit_id = u.id
  where pu.purchase_id = p_purchase_id and pu.line_id = p_line_id and u.id = p_unit_id and pu.released_at is null
  for update of u;
  if not found then raise exception 'Purchase unit not found.'; end if;

  if stock.sold_at is not null then
    p_at := stock.sold_at;
    p_details := coalesce(nullif(btrim(p_details), ''), 'Sold');
  elsif stock.status in ('sold', 'handed_over') then
    p_details := coalesce(nullif(btrim(p_details), ''), 'Recorded sale');
  elsif stock.retired_at is null and not exists (
    select 1 from public.items where id = stock.item_id and deleted_at is not null
  ) then
    raise exception 'Remove this unit from active stock before recording its disposal.';
  end if;

  if p_at is null or not isfinite(p_at) or p_details is null then raise exception 'Enter the disposal date, time and details.'; end if;
  recipient := jsonb_strip_nulls(jsonb_build_object(
    'full_name', nullif(btrim(p_recipient->>'full_name'), ''),
    'document_number', nullif(btrim(p_recipient->>'document_number'), ''),
    'identity_check', nullif(btrim(p_recipient->>'identity_check'), ''),
    'address', nullif(btrim(p_recipient->>'address'), ''),
    'telephone', nullif(btrim(p_recipient->>'telephone'), '')
  ));
  if length(recipient::text) > 2200 then raise exception 'Disposal recipient details are too long.'; end if;
  update public.purchase_units
    set disposed_at = p_at, disposal_details = btrim(p_details), disposal_staff = staff_label,
        disposal_recipient = recipient, disposal_sold_at = stock.sold_at
  where purchase_id = p_purchase_id and line_id = p_line_id and unit_id = p_unit_id;
end
$$;

create function app.issue_purchase_form(p_purchase_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  batch public.purchases;
  previous public.purchase_forms;
  form_id uuid;
  form_content jsonb;
  lines jsonb;
begin
  batch := app.lock_purchase(p_purchase_id);
  select jsonb_agg(jsonb_build_object(
    'stock_code', l.stock_code, 'paper_item_number', l.paper_item_number,
    'description', l.description, 'brand', l.brand, 'model', l.model,
    'identifying_features', l.identifying_features, 'condition', l.condition,
    'quantity', l.quantity, 'price_cents', l.price_cents
  ) order by l.created_at, l.id) into lines
  from public.purchase_lines l where l.purchase_id = batch.id and l.void_reason is null;
  if lines is null then raise exception 'Add at least one item before issuing the purchase form.'; end if;

  form_content := jsonb_build_object(
    'template_version', 1, 'number', batch.purchase_number, 'paper_reference', batch.paper_reference,
    'seller_name', batch.seller_snapshot->>'full_name', 'purchased_at', batch.purchased_at,
    'staff_name', batch.staff_name, 'price_cents', batch.price_cents, 'paid_cents', batch.paid_cents,
    'balance_cents', batch.balance_cents, 'items', lines,
    'payments', (select coalesce(jsonb_agg(jsonb_build_object(
      'amount_cents', p.amount_cents, 'paid_at', p.paid_at, 'method', p.method, 'reference', p.reference
    ) order by p.paid_at, p.id), '[]'::jsonb)
      from public.purchase_payments p where p.purchase_id = batch.id and p.void_reason is null)
  );
  select * into previous from public.purchase_forms where purchase_id = batch.id order by revision desc limit 1;
  if previous.snapshot = form_content then return previous.id; end if;

  insert into public.purchase_forms(purchase_id, revision, snapshot)
  values (batch.id, coalesce(previous.revision, 0) + 1, form_content)
  returning id into form_id;
  return form_id;
end
$$;

-- Security-invoker output for the authorised register. The order, stock and
-- acquisition policies all apply to their own side of the join.
create view public.purchase_unit_register with (security_invoker = true) as
select
  u.purchase_id, u.line_id, u.unit_id, u.unit_code, u.released_at,
  unit.status as stock_status, unit.retired_at, i.deleted_at as item_deleted_at,
  unit.sold_at, sale.code as sale_reference, sale.sale_price_cents,
  coalesce(case when u.disposal_sold_at is not distinct from unit.sold_at then u.disposal_staff end, sale.staff_name) as disposal_staff,
  case when u.disposal_sold_at is not distinct from unit.sold_at then u.disposal_recipient end as disposal_recipient,
  sale.buyer_name, sale.buyer_phone,
  case when u.disposal_sold_at is not distinct from unit.sold_at then u.disposed_at end as disposed_at,
  case when u.disposal_sold_at is not distinct from unit.sold_at then u.disposal_details end as disposal_details
from public.purchase_units u
join public.item_units unit on unit.id = u.unit_id
join public.items i on i.id = u.item_id
left join lateral (
  select o.code, unit.sale_price_cents, staff.full_name as staff_name, buyer.full_name as buyer_name, buyer.phone as buyer_phone
  from public.order_lines ol join public.orders o on o.id = ol.order_id
  left join public.staff_profiles staff on staff.user_id = o.sold_by
  left join public.leads buyer on buyer.id = o.lead_id
  where ol.item_unit_id = unit.id and o.status = 'paid' and o.kind = 'sale'
  order by o.paid_at desc nulls last, o.id limit 1
) sale on unit.sold_at is not null;
revoke all on public.purchase_unit_register from public, anon, authenticated;
grant select on public.purchase_unit_register to authenticated;

-- Public RPCs are invokers. The implementation lives in the unexposed app schema.
create function public.set_purchase_access(p_user_id uuid, p_allow boolean) returns void
language sql security invoker set search_path = '' as $$ select app.set_purchase_access(p_user_id, p_allow) $$;
create function public.save_purchase(p_request_id uuid, p_data jsonb, p_edit boolean) returns uuid
language sql security invoker set search_path = '' as $$ select app.save_purchase(p_request_id, p_data, p_edit) $$;
create function public.record_purchase_payment(p_request_id uuid, p_purchase_id uuid, p_data jsonb) returns uuid
language sql security invoker set search_path = '' as $$ select app.purchase_payment(p_request_id, p_purchase_id, p_data) $$;
create function public.reverse_purchase_payment(p_purchase_id uuid, p_payment_id uuid, p_reason text) returns void
language sql security invoker set search_path = '' as $$ select app.reverse_purchase_payment(p_purchase_id, p_payment_id, p_reason) $$;
create function public.save_purchase_line(p_request_id uuid, p_purchase_id uuid, p_data jsonb) returns uuid
language sql security invoker set search_path = '' as $$ select app.save_purchase_line(p_request_id, p_purchase_id, p_data) $$;
create function public.remove_purchase_line(p_purchase_id uuid, p_line_id uuid, p_reason text) returns void
language sql security invoker set search_path = '' as $$ select app.remove_purchase_line(p_purchase_id, p_line_id, p_reason) $$;
create function public.void_purchase(p_purchase_id uuid, p_reason text) returns void
language sql security invoker set search_path = '' as $$ select app.void_purchase(p_purchase_id, p_reason) $$;
create function public.record_purchase_disposal(p_purchase_id uuid, p_line_id uuid, p_unit_id uuid, p_at timestamptz, p_details text, p_recipient jsonb) returns void
language sql security invoker set search_path = '' as $$ select app.record_purchase_disposal(p_purchase_id, p_line_id, p_unit_id, p_at, p_details, p_recipient) $$;
create function public.issue_purchase_form(p_purchase_id uuid) returns uuid
language sql security invoker set search_path = '' as $$ select app.issue_purchase_form(p_purchase_id) $$;

revoke all on function
  app.require_purchase_access(), app.lock_purchase(uuid), app.purchase_seller_snapshot(uuid),
  app.touch_purchase_row(), app.audit_purchase_change(), app.prevent_purchase_consignment_overlap()
from public, anon, authenticated;

revoke all on function
  app.can_access_purchases(), app.set_purchase_access(uuid, boolean),
  app.save_purchase(uuid, jsonb, boolean), app.purchase_payment(uuid, uuid, jsonb),
  app.reverse_purchase_payment(uuid, uuid, text), app.save_purchase_line(uuid, uuid, jsonb),
  app.remove_purchase_line(uuid, uuid, text), app.void_purchase(uuid, text),
  app.record_purchase_disposal(uuid, uuid, uuid, timestamptz, text, jsonb), app.issue_purchase_form(uuid),
  public.can_access_purchases(), public.set_purchase_access(uuid, boolean),
  public.save_purchase(uuid, jsonb, boolean), public.record_purchase_payment(uuid, uuid, jsonb),
  public.reverse_purchase_payment(uuid, uuid, text), public.save_purchase_line(uuid, uuid, jsonb),
  public.remove_purchase_line(uuid, uuid, text), public.void_purchase(uuid, text),
  public.record_purchase_disposal(uuid, uuid, uuid, timestamptz, text, jsonb), public.issue_purchase_form(uuid)
from public, anon, authenticated;

grant execute on function
  app.can_access_purchases(), app.set_purchase_access(uuid, boolean),
  app.save_purchase(uuid, jsonb, boolean), app.purchase_payment(uuid, uuid, jsonb),
  app.reverse_purchase_payment(uuid, uuid, text), app.save_purchase_line(uuid, uuid, jsonb),
  app.remove_purchase_line(uuid, uuid, text), app.void_purchase(uuid, text),
  app.record_purchase_disposal(uuid, uuid, uuid, timestamptz, text, jsonb), app.issue_purchase_form(uuid),
  public.can_access_purchases(), public.set_purchase_access(uuid, boolean),
  public.save_purchase(uuid, jsonb, boolean), public.record_purchase_payment(uuid, uuid, jsonb),
  public.reverse_purchase_payment(uuid, uuid, text), public.save_purchase_line(uuid, uuid, jsonb),
  public.remove_purchase_line(uuid, uuid, text), public.void_purchase(uuid, text),
  public.record_purchase_disposal(uuid, uuid, uuid, timestamptz, text, jsonb), public.issue_purchase_form(uuid)
to authenticated;

create function public.find_purchase_sellers(p_query text)
returns table(id uuid, full_name text, document_type text, document_end text, phone_end text)
language sql stable security invoker set search_path = '' as $$
  with term as (
    select lower(btrim(left(p_query, 120))) as name,
           regexp_replace(p_query, '[^0-9]', '', 'g') as phone,
           upper(regexp_replace(p_query, '[^a-zA-Z0-9]', '', 'g')) as document
  )
  select s.id, s.full_name, s.document_type, right(s.document_key, 4),
    right(regexp_replace(s.telephone, '[^0-9]', '', 'g'), 4)
  from public.purchase_sellers s cross join term
  where length(term.name) >= 2 and (
    strpos(lower(s.full_name), term.name) > 0
    or (length(term.document) >= 3 and strpos(s.document_key, term.document) > 0)
    or (length(term.phone) >= 3 and strpos(regexp_replace(s.telephone, '[^0-9]', '', 'g'), term.phone) > 0)
  )
  order by s.full_name, s.id limit 25
$$;

create function public.find_purchases(p_query text, p_from date default null, p_to date default null, p_offset integer default 0, p_limit integer default 30)
returns table(id uuid, purchase_number text, purchased_at timestamptz, seller_name text, paper_reference text,
  price_cents bigint, paid_cents bigint, balance_cents bigint, is_void boolean)
language sql stable security invoker set search_path = '' as $$
  with term as (
    select lower(btrim(left(coalesce(p_query, ''), 120))) as name,
           upper(regexp_replace(coalesce(p_query, ''), '[^a-zA-Z0-9.]', '', 'g')) as code,
           upper(regexp_replace(coalesce(p_query, ''), '[^a-zA-Z0-9]', '', 'g')) as document
  )
  select p.id, p.purchase_number, p.purchased_at, p.seller_snapshot->>'full_name', p.paper_reference,
    p.price_cents, p.paid_cents, p.balance_cents, p.void_reason is not null
  from public.purchases p cross join term
  where (p_from is null or p.purchased_at >= p_from::timestamp at time zone 'Africa/Johannesburg')
    and (p_to is null or p.purchased_at < (p_to + 1)::timestamp at time zone 'Africa/Johannesburg')
    and (term.name = '' or
      strpos(lower(p.purchase_number), term.name) > 0 or
      strpos(lower(coalesce(p.paper_reference, '')), term.name) > 0 or
      strpos(lower(p.seller_snapshot->>'full_name'), term.name) > 0 or
      (length(term.document) >= 3 and strpos(
        upper(regexp_replace(p.seller_snapshot->>'document_number', '[^a-zA-Z0-9]', '', 'g')), term.document) > 0) or
      (length(term.code) >= 2 and exists (
        select 1 from public.purchase_units u join public.purchase_lines l on l.id = u.line_id
        where u.purchase_id = p.id and (u.released_at is null or p.void_reason is not null)
          and (strpos(u.unit_code, term.code) = 1 or strpos(l.stock_code, term.code) = 1)
      ))
    )
  order by p.purchased_at desc, p.id desc
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 30), 1), 250)
$$;

revoke all on function public.find_purchase_sellers(text), public.find_purchases(text, date, date, integer, integer)
from public, anon, authenticated;
grant execute on function public.find_purchase_sellers(text), public.find_purchases(text, date, date, integer, integer)
to authenticated;
