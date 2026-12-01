create table public.consignment_suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  email text check (length(email)<=254),
  phone text check (length(phone)<=40),
  payment_details text check (length(payment_details)<=1000),
  private_notes text check (length(private_notes)<=4000),
  created_at timestamptz not null default now()
);

create table public.consignment_batches (
  id uuid primary key default gen_random_uuid(),
  sequence_no bigint generated always as identity unique,
  code text generated always as (
    'CON-' || lpad(sequence_no::text,greatest(4,length(sequence_no::text)),'0')
  ) stored not null unique,
  supplier_id uuid not null references public.consignment_suppliers(id),
  received_on date not null,
  supplier_bps integer not null check (supplier_bps between 0 and 10000),
  take_more_bps integer generated always as (10000-supplier_bps) stored not null,
  expense_treatment text not null check (expense_treatment in ('deduct_before_split','payer_absorbs')),
  created_at timestamptz not null default now()
);
create index consignment_batches_supplier_idx on public.consignment_batches(supplier_id,received_on desc);

alter table public.item_units
  add column consignment_batch_id uuid references public.consignment_batches(id),
  add column consignment_returned_at timestamptz,
  add constraint consignment_unit_and_batch unique(id,consignment_batch_id),
  add constraint consignment_return_has_batch check (
    consignment_returned_at is null or (consignment_batch_id is not null and retired_at is not null)
  );
create index consignment_units_batch_idx on public.item_units(consignment_batch_id) where consignment_batch_id is not null;

alter table public.order_lines add column consignment_paid_price_cents bigint;
create function app.remember_consignment_sale()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.sold_price_cents is not null and exists(
    select 1 from public.item_units where id=new.item_unit_id and consignment_batch_id is not null
  ) then
    new.consignment_paid_price_cents:=new.sold_price_cents;
  end if;
  return new;
end;
$$;
revoke all on function app.remember_consignment_sale() from public,anon,authenticated;
create trigger remember_consignment_sale before update of sold_price_cents on public.order_lines
for each row execute function app.remember_consignment_sale();

create table public.consignment_expenses (
  id uuid primary key,
  batch_id uuid not null references public.consignment_batches(id),
  kind text not null check (kind in ('repairs','transport','cleaning','other')),
  paid_by text not null check (paid_by in ('supplier','take_more')),
  amount_cents bigint not null check (amount_cents between 1 and 9999999999),
  incurred_on date not null,
  memo text check (length(memo)<=1000),
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(id,batch_id)
);
create index consignment_expenses_batch_idx on public.consignment_expenses(batch_id,incurred_on);

create table public.consignment_expense_units (
  expense_id uuid not null,
  batch_id uuid not null,
  unit_id uuid not null,
  amount_cents bigint not null check (amount_cents>=0),
  primary key(expense_id,unit_id),
  foreign key(expense_id,batch_id) references public.consignment_expenses(id,batch_id),
  foreign key(unit_id,batch_id) references public.item_units(id,consignment_batch_id)
);
create index consignment_expense_units_unit_idx on public.consignment_expense_units(unit_id,batch_id);

create table public.consignment_payouts (
  id uuid primary key,
  supplier_id uuid not null references public.consignment_suppliers(id),
  amount_cents bigint not null check (amount_cents between 1 and 9999999999),
  paid_on date not null,
  method text not null check (method in ('eft','cash','other')),
  reference text not null check (length(btrim(reference)) between 1 and 200),
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index consignment_payouts_supplier_idx on public.consignment_payouts(supplier_id,paid_on desc);

do $$
declare name text;
begin
  foreach name in array array['consignment_suppliers','consignment_batches','consignment_expenses','consignment_expense_units','consignment_payouts'] loop
    execute format('alter table public.%I enable row level security',name);
    execute format('revoke all on public.%I from public,anon,authenticated',name);
    execute format('grant select on public.%I to authenticated',name);
    execute format('create policy "staff read consignment" on public.%I for select to authenticated using ((select app.is_staff()))',name);
  end loop;
end;
$$;

grant insert(name,email,phone,payment_details,private_notes),update(name,email,phone,payment_details,private_notes)
on public.consignment_suppliers to authenticated;
grant insert(supplier_id,received_on,supplier_bps,expense_treatment) on public.consignment_batches to authenticated;
create policy "staff add suppliers" on public.consignment_suppliers for insert to authenticated with check ((select app.is_staff()));
create policy "staff update suppliers" on public.consignment_suppliers for update to authenticated
  using ((select app.is_staff())) with check ((select app.is_staff()));
create policy "staff receive batches" on public.consignment_batches for insert to authenticated with check ((select app.is_staff()));

create function public.assign_consignment_units(p_item_id uuid,p_batch_id uuid,p_unit_ids uuid[])
returns void language plpgsql security definer set search_path='' as $$
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  if p_batch_id is null or not exists(select 1 from public.consignment_batches where id=p_batch_id) then raise exception 'Choose a batch.'; end if;
  if coalesce(cardinality(p_unit_ids),0)=0 then raise exception 'Select at least one unit.'; end if;
  perform 1 from public.items where id=p_item_id and deleted_at is null for update;
  if not found then raise exception 'Listing not found.'; end if;
  if exists(select 1 from unnest(p_unit_ids) selected(id) left join public.item_units u on u.id=selected.id
    where u.item_id is distinct from p_item_id or u.retired_at is not null
      or (u.consignment_batch_id is distinct from p_batch_id and (u.consignment_batch_id is not null
        or u.current_order_line_id is not null or u.status in ('sold','handed_over','reserved')
        or exists(select 1 from public.order_lines l where l.item_unit_id=u.id)))) then
    raise exception 'Only unassigned units without order history can join a consignment batch.';
  end if;
  update public.item_units set consignment_batch_id=p_batch_id
  where id=any(p_unit_ids) and consignment_batch_id is null;
end;
$$;

create function app.guard_consignment_units()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' then
    if old.consignment_batch_id is not null then
      raise exception 'Keep the consignment unit record. Return the unit to its supplier.';
    end if;
    return old;
  end if;
  if new.consignment_batch_id is not null then
    if new.retired_at is not null and new.consignment_returned_at is null then
      raise exception 'Return the numbered consignment unit to its supplier instead of reducing the stock count.';
    end if;
    if new.status in ('sold','handed_over') and new.status is distinct from old.status and new.current_order_line_id is null then
      raise exception 'Record a sale on an order for this consignment unit.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.guard_consignment_units() from public,anon,authenticated;
create trigger guard_consignment_units before update or delete on public.item_units
for each row execute function app.guard_consignment_units();

create function public.return_consignment_unit(p_unit_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare unit public.item_units;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  perform 1 from public.items i join public.item_units u on u.item_id=i.id where u.id=p_unit_id for update of i;
  select * into unit from public.item_units where id=p_unit_id for update;
  if not found or unit.consignment_batch_id is null then raise exception 'Consignment unit not found.'; end if;
  if unit.consignment_returned_at is not null then return unit.item_id; end if;
  if unit.retired_at is not null or unit.current_order_line_id is not null or unit.status in ('sold','reserved','handed_over') then
    raise exception 'Release the unit from its order before returning it to the supplier.';
  end if;
  update public.item_units set consignment_returned_at=now(),retired_at=now() where id=p_unit_id;
  update public.items set stock_quantity=(select count(*) from public.item_units where item_id=unit.item_id and retired_at is null)
    where id=unit.item_id;
  return unit.item_id;
end;
$$;

create function public.record_consignment_expense(p_request_id uuid,p_batch_id uuid,p_kind text,p_paid_by text,
  p_cents bigint,p_date date,p_memo text,p_unit_ids uuid[])
returns void language plpgsql security definer set search_path='' as $$
declare units uuid[]; previous public.consignment_expenses;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  perform 1 from public.consignment_suppliers s join public.consignment_batches b on b.supplier_id=s.id where b.id=p_batch_id for update of s;
  if not found then raise exception 'Batch not found.'; end if;
  select array_agg(distinct unit_id order by unit_id) into units from unnest(p_unit_ids) unit_id;
  if units is null or exists(select 1 from unnest(units) unit_id where not exists (
    select 1 from public.item_units where id=unit_id and consignment_batch_id=p_batch_id
  )) then raise exception 'Select at least one unit from this batch.'; end if;
  if p_date is null or p_date>(now() at time zone 'Africa/Johannesburg')::date then raise exception 'Enter the actual expense date.'; end if;
  select * into previous from public.consignment_expenses where id=p_request_id;
  if found then
    if row(previous.batch_id,previous.kind,previous.paid_by,previous.amount_cents,previous.incurred_on,previous.memo)
      is distinct from row(p_batch_id,p_kind,p_paid_by,p_cents,p_date,nullif(btrim(p_memo),''))
      or units is distinct from (select array_agg(unit_id order by unit_id) from public.consignment_expense_units where expense_id=p_request_id)
    then raise exception 'Refresh before recording a different expense.'; end if;
    return;
  end if;
  insert into public.consignment_expenses(id,batch_id,kind,paid_by,amount_cents,incurred_on,memo,recorded_by)
    values(p_request_id,p_batch_id,p_kind,p_paid_by,p_cents,p_date,nullif(btrim(p_memo),''),auth.uid());
  insert into public.consignment_expense_units(expense_id,batch_id,unit_id,amount_cents)
    select p_request_id,p_batch_id,unit_id,app.unit_cost_share(p_cents,position,cardinality(units))
    from unnest(units) with ordinality as selected(unit_id,position);
end;
$$;

create view public.consignment_unit_accounts with (security_invoker=true) as
with amounts as (
  select u.id as unit_id,u.item_id,u.code as unit_code,i.title,
    b.id as batch_id,b.code as batch_code,b.supplier_id,b.supplier_bps,b.take_more_bps,b.expense_treatment,b.received_on,
    o.id as order_id,o.code as order_code,
    case when u.consignment_returned_at is not null then 'Returned'
      when o.kind='sale' and o.status='paid' and coalesce(received.net_cents,o.charged_total_cents)>=o.charged_total_cents then 'Sold'
      when i.deleted_at is not null then 'Withdrawn'
      when o.kind='hire' and o.status='paid' then 'On hire'
      when o.id is not null then 'Awaiting payment'
      when u.status='reserved' then 'Held'
      else 'Available' end as stock_state,
    case when o.kind='sale' then l.sold_price_cents end as selling_price_cents,
    coalesce(cost.total,0)::bigint as expenses_cents,coalesce(cost.supplier,0)::bigint as supplier_expenses_cents
  from public.item_units u join public.items i on i.id=u.item_id
  join public.consignment_batches b on b.id=u.consignment_batch_id
  left join public.order_lines l on l.id=u.current_order_line_id
  left join public.orders o on o.id=l.order_id
  left join lateral (
    select sum(case when entry_kind='payment' then amount_cents else -amount_cents end) as net_cents
    from public.order_receipts r where r.order_id=o.id
  ) received on true
  left join lateral (
    select sum(a.amount_cents) as total,sum(a.amount_cents) filter(where e.paid_by='supplier') as supplier
    from public.consignment_expense_units a join public.consignment_expenses e on e.id=a.expense_id where a.unit_id=u.id
  ) cost on true
), proceeds as (
  select amounts.*,
    case when stock_state='Sold' then coalesce(selling_price_cents,0) else 0 end as collected_goods_cents
  from amounts
), totals as (
  select proceeds.*,case when expense_treatment='deduct_before_split' then least(expenses_cents,collected_goods_cents) else 0 end as reimbursed_cents
  from proceeds
), shares as (
  select totals.*,
    round((collected_goods_cents-reimbursed_cents)::numeric*supplier_bps/10000)::bigint as supplier_share_cents,
    case when expenses_cents=0 then 0 else
      round(reimbursed_cents::numeric*supplier_expenses_cents/expenses_cents)::bigint end as supplier_reimbursed_cents
  from totals
)
select shares.*,collected_goods_cents-reimbursed_cents-supplier_share_cents as take_more_share_cents,
  supplier_share_cents+supplier_reimbursed_cents as supplier_earned_cents
from shares;
revoke all on public.consignment_unit_accounts from public,anon,authenticated;
grant select on public.consignment_unit_accounts to authenticated;

create view public.consignment_cancelled_sales with (security_invoker=true) as
select b.supplier_id,l.id,l.unit_code,o.id as order_id,o.code as order_code,
  o.voided_at,l.consignment_paid_price_cents as selling_price_cents
from public.order_lines l join public.item_units u on u.id=l.item_unit_id
join public.consignment_batches b on b.id=u.consignment_batch_id
join public.orders o on o.id=l.order_id
where o.kind='sale' and o.status='void' and l.consignment_paid_price_cents is not null;
revoke all on public.consignment_cancelled_sales from public,anon,authenticated;
grant select on public.consignment_cancelled_sales to authenticated;

create function public.consignment_statement(p_supplier_id uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'supplier',to_jsonb(s),
    'batches',coalesce((select jsonb_agg(to_jsonb(b) order by b.received_on desc,b.code)
      from public.consignment_batches b where b.supplier_id=s.id),'[]'),
    'units',coalesce((select jsonb_agg(to_jsonb(u) order by u.batch_code,u.unit_code)
      from public.consignment_unit_accounts u where u.supplier_id=s.id),'[]'),
    'expenses',coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object('batch_code',b.code,'units',(
      select jsonb_agg(u.code order by u.code) from public.consignment_expense_units a
      join public.item_units u on u.id=a.unit_id where a.expense_id=e.id
      )) order by e.incurred_on desc,e.id)
      from public.consignment_expenses e join public.consignment_batches b on b.id=e.batch_id where b.supplier_id=s.id),'[]'),
    'payouts',coalesce((select jsonb_agg(to_jsonb(p) order by p.paid_on desc,p.created_at desc)
      from public.consignment_payouts p where p.supplier_id=s.id),'[]'),
    'cancellations',coalesce((select jsonb_agg(to_jsonb(v) order by v.voided_at desc)
      from public.consignment_cancelled_sales v where v.supplier_id=s.id),'[]')
  ) from public.consignment_suppliers s where s.id=p_supplier_id
$$;
revoke all on function public.consignment_statement(uuid) from public,anon;
grant execute on function public.consignment_statement(uuid) to authenticated;

create function public.record_consignment_payout(p_request_id uuid,p_supplier_id uuid,p_cents bigint,
  p_date date,p_method text,p_reference text)
returns void language plpgsql security definer set search_path='' as $$
declare due bigint; previous public.consignment_payouts;
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  perform 1 from public.consignment_suppliers where id=p_supplier_id for update;
  if not found then raise exception 'Supplier not found.'; end if;
  select * into previous from public.consignment_payouts where id=p_request_id;
  if found then
    if row(previous.supplier_id,previous.amount_cents,previous.paid_on,previous.method,previous.reference)
       is distinct from row(p_supplier_id,p_cents,p_date,p_method,btrim(p_reference))
    then raise exception 'Refresh before recording a different payout.'; end if;
    return;
  end if;
  if p_date is null or p_date>(now() at time zone 'Africa/Johannesburg')::date then raise exception 'Enter the actual payout date.'; end if;
  -- Serialize with payment, cancellation, refund and when an order is reopened.
  perform 1 from public.orders o where exists(
    select 1 from public.order_lines l join public.item_units u on u.id=l.item_unit_id
    join public.consignment_batches b on b.id=u.consignment_batch_id where l.order_id=o.id and b.supplier_id=p_supplier_id
  ) order by o.id for update;
  select coalesce(sum(supplier_earned_cents),0) -
    (select coalesce(sum(amount_cents),0) from public.consignment_payouts where supplier_id=p_supplier_id)
    into due from public.consignment_unit_accounts where supplier_id=p_supplier_id;
  if p_cents is null or p_cents<=0 or p_cents>due then raise exception 'Payout exceeds the supplier balance from collected sales.'; end if;
  insert into public.consignment_payouts(id,supplier_id,amount_cents,paid_on,method,reference,recorded_by)
    values(p_request_id,p_supplier_id,p_cents,p_date,p_method,btrim(p_reference),auth.uid());
end;
$$;

revoke all on function public.assign_consignment_units(uuid,uuid,uuid[]),public.return_consignment_unit(uuid),
  public.record_consignment_expense(uuid,uuid,text,text,bigint,date,text,uuid[]),
  public.record_consignment_payout(uuid,uuid,bigint,date,text,text) from public,anon;
grant execute on function public.assign_consignment_units(uuid,uuid,uuid[]),public.return_consignment_unit(uuid),
  public.record_consignment_expense(uuid,uuid,text,text,bigint,date,text,uuid[]),
  public.record_consignment_payout(uuid,uuid,bigint,date,text,text) to authenticated;
notify pgrst,'reload schema';
