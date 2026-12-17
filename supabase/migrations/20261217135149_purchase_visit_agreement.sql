-- The visit agreement extends the existing register. Issued PDFs carry their
-- template version and all the values required for a reprint.
alter table public.purchases
  add column visit_details jsonb not null default '{}'::jsonb check (jsonb_typeof(visit_details) = 'object'),
  drop constraint purchases_identity_check_check,
  add constraint purchases_identity_check_check
    check (identity_check in ('pending', 'original_id', 'original_passport', 'other', 'historical_record'));

alter table public.purchase_documents
  drop constraint purchase_documents_category_check,
  add constraint purchase_documents_category_check
    check (category in ('identity', 'seller_authority', 'signed_form', 'payment_proof', 'item_photo', 'supporting'));

-- Includes removed links so a replacement cannot inherit an earlier signed
-- document's article reference. Preserve existing audit and edit timestamps.
alter table public.purchase_lines add column form_line_number integer;
alter table public.purchase_lines disable trigger purchase_line_updated_at;
alter table public.purchase_lines disable trigger purchase_history;
with numbered as (
  select id, row_number() over (partition by purchase_id order by created_at, id) as number
  from public.purchase_lines
)
update public.purchase_lines l set form_line_number = numbered.number
from numbered where numbered.id = l.id;
alter table public.purchase_lines enable trigger purchase_history;
alter table public.purchase_lines enable trigger purchase_line_updated_at;
alter table public.purchase_lines
  alter column form_line_number set not null,
  add constraint purchase_lines_form_number_positive check (form_line_number > 0),
  add constraint purchase_lines_form_number_key unique (purchase_id, form_line_number);

create function app.assign_purchase_form_line() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.purchases where id = new.purchase_id for update;
  select coalesce(max(form_line_number), 0) + 1 into new.form_line_number
    from public.purchase_lines where purchase_id = new.purchase_id;
  return new;
end
$$;
revoke all on function app.assign_purchase_form_line() from public, anon, authenticated;
create trigger assign_purchase_form_line before insert on public.purchase_lines
  for each row execute function app.assign_purchase_form_line();

-- The letterhead is provisioned on the private project from the approved form.
-- It is copied into each newly issued document so later edits cannot change it.
create table app.purchase_visit_letterhead (
  singleton boolean primary key default true check (singleton),
  legal_name text not null check (length(legal_name) between 1 and 120),
  registration_number text not null check (length(registration_number) between 1 and 40),
  telephone text not null check (length(telephone) between 1 and 30),
  physical_address text not null check (length(physical_address) between 1 and 160)
);
revoke all on app.purchase_visit_letterhead from public, anon, authenticated;

create function app.normalise_purchase_visit(p_details jsonb, p_identity_check text) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  checked_by text := nullif(btrim(p_details->>'identity_checked_by'), '');
  other_method text := nullif(btrim(p_details->>'identity_other'), '');
  capacity text := nullif(btrim(p_details->>'seller_capacity'), '');
  authority text := nullif(btrim(p_details->>'authority_details'), '');
  ownership text := nullif(btrim(p_details->>'ownership_notes'), '');
  terms text := nullif(btrim(p_details->>'agreed_terms'), '');
  due_date date := nullif(p_details->>'balance_due_on', '')::date;
  signed_time timestamptz := nullif(p_details->>'signed_at', '')::timestamptz;
begin
  if jsonb_typeof(p_details) is distinct from 'object' then raise exception 'Invalid visit details.'; end if;
  if capacity is not null and capacity not in ('owner', 'representative') then
    raise exception 'Choose how the seller is authorised to sell.';
  end if;
  if p_identity_check = 'other' and other_method is null then raise exception 'Describe the original identity document checked.'; end if;
  if length(checked_by) > 180 or length(other_method) > 120 or length(authority) > 400
     or length(ownership) > 700 or length(terms) > 600 then
    raise exception 'Shorten the visit details and attach supporting documents if needed.';
  end if;
  if (due_date is not null and not isfinite(due_date)) or (signed_time is not null and not isfinite(signed_time)) then
    raise exception 'Enter a valid due date and signing time.';
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'identity_matched', case when p_identity_check <> 'pending' then (p_details->>'identity_matched')::boolean end,
    'identity_checked_by', case when p_identity_check <> 'pending' then checked_by end,
    'identity_other', case when p_identity_check = 'other' then other_method end,
    'paper_id_copy_retained', (p_details->>'paper_id_copy_retained')::boolean,
    'seller_capacity', capacity, 'authority_details', authority, 'ownership_notes', ownership,
    'balance_due_on', due_date, 'agreed_terms', terms, 'signed_at', signed_time,
    'seller_received_copy', (p_details->>'seller_received_copy')::boolean
  ));
end
$$;
revoke all on function app.normalise_purchase_visit(jsonb, text) from public, anon, authenticated;

create or replace function app.save_purchase(p_request_id uuid, p_data jsonb, p_edit boolean) returns uuid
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
  visit jsonb;
  identity_changed boolean := false;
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
  if p_edit and batch.seller_id is distinct from seller then
    if batch.paid_cents > 0 then raise exception 'Reverse recorded payments before changing the seller.'; end if;
    if exists (
      select 1 from public.purchase_documents
      where purchase_id = batch.id and archived_reason is null
        and category in ('identity', 'seller_authority', 'signed_form', 'payment_proof')
    ) then raise exception 'Archive the previous seller documents before changing the seller.'; end if;
  end if;
  if p_edit and batch.seller_id = seller then
    identity_changed :=
      (batch.seller_snapshot->>'document_type') is distinct from (seller_details->>'document_type')
      or (batch.seller_snapshot->>'issuing_country') is distinct from (seller_details->>'issuing_country')
      or upper(regexp_replace(batch.seller_snapshot->>'document_number', '[^a-zA-Z0-9]', '', 'g'))
        is distinct from upper(regexp_replace(seller_details->>'document_number', '[^a-zA-Z0-9]', '', 'g'));
    if identity_changed then
      if exists (
        select 1 from public.purchase_documents
        where purchase_id = batch.id and archived_reason is null and category in ('identity', 'signed_form')
      ) then raise exception 'Archive the previous ID copy or signed form before changing the identity document.'; end if;
      verification := 'pending';
    end if;
  end if;

  visit := app.normalise_purchase_visit(
    coalesce(p_data->'visit_details', case when batch.seller_id = seller then batch.visit_details end, '{}'::jsonb),
    verification
  );
  if identity_changed then visit := visit - 'paper_id_copy_retained'; end if;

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
        paper_reference = paper, identity_check = verification, visit_details = visit
    where id = batch.id;
  else
    update app.purchase_counter set last_number = last_number + 1 where singleton returning last_number into assigned_number;
    insert into public.purchases(id, number, seller_id, seller_snapshot, purchased_at, staff_id, staff_name,
      identity_check, price_cents, paper_reference, visit_details)
    values (p_request_id, assigned_number, seller, seller_details, bought_at, staff, staff_label,
      verification, price, paper, visit);

    if coalesce((p_data->>'initial_paid_cents')::bigint, 0) > 0 then
      perform app.purchase_payment(p_request_id, p_request_id,
        jsonb_build_object('amount_cents', p_data->'initial_paid_cents', 'method', p_data->'initial_method',
          'reference', p_data->'initial_reference', 'paid_at', bought_at));
    end if;
  end if;
  return p_request_id;
end
$$;

create function app.issue_visit_purchase_form(p_purchase_id uuid, p_payment_ids uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  batch public.purchases;
  previous public.purchase_forms;
  letterhead jsonb;
  lines jsonb;
  selected_payments jsonb;
  selected_count integer;
  paid_now bigint;
  form_content jsonb;
  form_id uuid;
begin
  batch := app.lock_purchase(p_purchase_id);
  select to_jsonb(l) - 'singleton' into letterhead from app.purchase_visit_letterhead l where singleton;
  if letterhead is null then raise exception 'The purchase form letterhead is not configured.'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'stock_code', l.stock_code, 'paper_item_number', l.paper_item_number, 'line_number', l.form_line_number,
    'description', l.description, 'brand', l.brand, 'model', l.model, 'identifying_features', l.identifying_features,
    'condition', l.condition, 'quantity', l.quantity, 'price_cents', l.price_cents
  ) order by l.form_line_number), '[]'::jsonb) into lines
  from public.purchase_lines l where l.purchase_id = batch.id and l.void_reason is null;

  select count(*), coalesce(sum(p.amount_cents), 0), coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'amount_cents', p.amount_cents, 'paid_at', p.paid_at, 'method', p.method, 'reference', p.reference
  ) order by p.paid_at, p.id), '[]'::jsonb)
    into selected_count, paid_now, selected_payments
  from public.purchase_payments p
  where p.purchase_id = batch.id and p.id = any(p_payment_ids) and p.void_reason is null;
  if selected_count <> coalesce(cardinality(p_payment_ids), 0) then
    raise exception 'Select current payments from this purchase only.';
  end if;

  form_content := jsonb_build_object(
    'template_version', 2, 'number', batch.purchase_number, 'paper_reference', batch.paper_reference,
    'letterhead', letterhead, 'purchased_at', batch.purchased_at, 'staff_name', batch.staff_name,
    'seller_id', batch.seller_id, 'seller', batch.seller_snapshot - 'email', 'identity_check', batch.identity_check, 'visit_details', batch.visit_details,
    'id_copy_retained', coalesce((batch.visit_details->>'paper_id_copy_retained')::boolean, false) or exists (
      select 1 from public.purchase_documents d where d.purchase_id = batch.id and d.category = 'identity'
        and d.ready_at is not null and d.archived_reason is null
    ),
    'price_cents', batch.price_cents, 'paid_now_cents', paid_now, 'balance_cents', batch.balance_cents,
    'items', lines, 'payments', selected_payments,
    'next_line_number', (select coalesce(max(form_line_number), 0) + 1 from public.purchase_lines where purchase_id = batch.id)
  );
  select * into previous from public.purchase_forms where purchase_id = batch.id order by revision desc limit 1;
  if previous.snapshot = form_content then return previous.id; end if;
  insert into public.purchase_forms(purchase_id, revision, snapshot)
    values (batch.id, coalesce(previous.revision, 0) + 1, form_content) returning id into form_id;
  return form_id;
end
$$;

create function public.issue_visit_purchase_form(p_purchase_id uuid, p_payment_ids uuid[]) returns uuid
language sql security invoker set search_path = '' as $$
  select app.issue_visit_purchase_form(p_purchase_id, p_payment_ids)
$$;
revoke all on function app.issue_visit_purchase_form(uuid, uuid[]), public.issue_visit_purchase_form(uuid, uuid[])
from public, anon, authenticated;
grant execute on function app.issue_visit_purchase_form(uuid, uuid[]), public.issue_visit_purchase_form(uuid, uuid[])
to authenticated;
