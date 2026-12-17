create table public.purchase_documents (
  id uuid primary key,
  purchase_id uuid not null references public.purchases(id),
  line_id uuid,
  object_key text generated always as (purchase_id::text || '/' || id::text) stored not null unique,
  category text not null check (category in ('identity', 'signed_form', 'payment_proof', 'item_photo', 'supporting')),
  file_name text not null check (length(btrim(file_name)) between 1 and 180),
  content_type text not null check (content_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 26214400),
  uploaded_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  archived_reason text check (length(btrim(archived_reason)) between 3 and 400),
  foreign key (line_id, purchase_id) references public.purchase_lines(id, purchase_id),
  check ((category = 'item_photo') = (line_id is not null)),
  check (category <> 'item_photo' or content_type like 'image/%')
);
create index purchase_documents_batch_idx on public.purchase_documents(purchase_id, created_at);
alter table public.purchase_documents enable row level security;
revoke all on public.purchase_documents from public, anon, authenticated;
grant select on public.purchase_documents to authenticated;
create policy purchase_staff_read on public.purchase_documents for select to authenticated
  using ((select app.can_access_purchases()));
create trigger purchase_history after insert or update on public.purchase_documents
  for each row execute function app.audit_purchase_change();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('purchase-evidence', 'purchase-evidence', false, 26214400, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  ('purchase-evidence-backups', 'purchase-evidence-backups', false, 26214400, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

-- Staff upload directly with their session into one reserved key. They cannot
-- overwrite, read or sign an object through Storage. The download route checks
-- the purchase permission each time and records the request.
create policy purchase_evidence_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'purchase-evidence' and (select app.can_access_purchases()) and exists (
    select 1 from public.purchase_documents d join public.purchases p on p.id = d.purchase_id
    where d.object_key = storage.objects.name and d.uploaded_by = (select auth.uid())
      and d.ready_at is null and d.archived_reason is null and d.created_at > now() - interval '1 day'
      and p.void_reason is null
  )
);

create function app.reserve_purchase_document(p_request_id uuid, p_purchase_id uuid, p_data jsonb)
returns public.purchase_documents language plpgsql security definer set search_path = '' as $$
declare entry public.purchase_documents;
begin
  perform app.lock_purchase(p_purchase_id);
  select * into entry from public.purchase_documents where id = p_request_id;
  if found then
    if entry.purchase_id <> p_purchase_id or entry.uploaded_by is distinct from auth.uid() or entry.archived_reason is not null then
      raise exception 'Invalid document request.';
    end if;
    return entry;
  end if;

  if (select count(*) from public.purchase_documents where purchase_id = p_purchase_id and archived_reason is null
    and (ready_at is not null or created_at > now() - interval '1 day')) >= 100 then
    raise exception 'This purchase already has 100 active documents.';
  end if;

  insert into public.purchase_documents(id, purchase_id, line_id, category, file_name, content_type, size_bytes)
  values (p_request_id, p_purchase_id, (p_data->>'line_id')::uuid, p_data->>'category', btrim(p_data->>'file_name'),
    p_data->>'content_type', (p_data->>'size_bytes')::integer)
  returning * into entry;
  return entry;
end
$$;

create function app.finish_purchase_document(p_purchase_id uuid, p_document_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare entry public.purchase_documents;
begin
  perform app.lock_purchase(p_purchase_id);
  select * into entry from public.purchase_documents where id = p_document_id and purchase_id = p_purchase_id for update;
  if not found or entry.archived_reason is not null then raise exception 'Document not found.'; end if;
  if entry.ready_at is not null then return; end if;

  -- Only the server can place bytes in the backup bucket. An entry can become
  -- ready after both copies exist, including on a retry after a lost response.
  if (select count(distinct bucket_id) from storage.objects
      where bucket_id in ('purchase-evidence', 'purchase-evidence-backups') and name = entry.object_key
        and metadata->>'size' = entry.size_bytes::text and metadata->>'mimetype' = entry.content_type) <> 2 then
    raise exception 'The upload or backup is incomplete.';
  end if;

  update public.purchase_documents set ready_at = now() where id = entry.id;
end
$$;

create function app.archive_purchase_document(p_purchase_id uuid, p_document_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.lock_purchase(p_purchase_id);
  if coalesce(length(btrim(p_reason)), 0) < 3 then raise exception 'Enter a correction reason.'; end if;
  update public.purchase_documents set archived_reason = btrim(p_reason)
  where purchase_id = p_purchase_id and id = p_document_id and archived_reason is null;
end
$$;

create function app.log_purchase_download(p_purchase_id uuid, p_entity_id uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_purchase_access();
  if p_action = 'document_download' then
    if not exists (select 1 from public.purchase_documents where id = p_entity_id and purchase_id = p_purchase_id and ready_at is not null) then
      raise exception 'Document not found.';
    end if;
  elsif p_action = 'form_download' then
    if not exists (select 1 from public.purchase_forms where id = p_entity_id and purchase_id = p_purchase_id) then
      raise exception 'Form not found.';
    end if;
  elsif p_action is distinct from 'register_download' then
    raise exception 'Invalid download type.';
  end if;

  insert into public.purchase_audit(purchase_id, entity, action, actor_id, actor_name, after_state)
  values (p_purchase_id, 'download', p_action, auth.uid(),
    (select full_name from public.staff_profiles where user_id = (select auth.uid())),
    jsonb_build_object('id', p_entity_id));
end
$$;

create function public.reserve_purchase_document(p_request_id uuid, p_purchase_id uuid, p_data jsonb)
returns public.purchase_documents language sql security invoker set search_path = '' as $$
  select app.reserve_purchase_document(p_request_id, p_purchase_id, p_data)
$$;
create function public.finish_purchase_document(p_purchase_id uuid, p_document_id uuid) returns void
language sql security invoker set search_path = '' as $$ select app.finish_purchase_document(p_purchase_id, p_document_id) $$;
create function public.archive_purchase_document(p_purchase_id uuid, p_document_id uuid, p_reason text) returns void
language sql security invoker set search_path = '' as $$ select app.archive_purchase_document(p_purchase_id, p_document_id, p_reason) $$;
create function public.log_purchase_download(p_action text, p_purchase_id uuid default null, p_entity_id uuid default null) returns void
language sql security invoker set search_path = '' as $$ select app.log_purchase_download(p_purchase_id, p_entity_id, p_action) $$;

revoke all on function
  app.reserve_purchase_document(uuid, uuid, jsonb), app.finish_purchase_document(uuid, uuid),
  app.archive_purchase_document(uuid, uuid, text), app.log_purchase_download(uuid, uuid, text),
  public.reserve_purchase_document(uuid, uuid, jsonb), public.finish_purchase_document(uuid, uuid),
  public.archive_purchase_document(uuid, uuid, text), public.log_purchase_download(text, uuid, uuid)
from public, anon, authenticated;
grant execute on function
  app.reserve_purchase_document(uuid, uuid, jsonb), app.finish_purchase_document(uuid, uuid),
  app.archive_purchase_document(uuid, uuid, text), app.log_purchase_download(uuid, uuid, text),
  public.reserve_purchase_document(uuid, uuid, jsonb), public.finish_purchase_document(uuid, uuid),
  public.archive_purchase_document(uuid, uuid, text), public.log_purchase_download(text, uuid, uuid)
to authenticated;

create view public.purchase_register_entries with (security_invoker = true) as
select
  p.id as purchase_id, p.purchase_number, p.paper_reference, p.purchased_at, p.staff_name,
  p.seller_snapshot, p.identity_check, p.void_reason, p.price_cents, p.paid_cents, p.balance_cents,
  l.id as line_id, l.stock_code, u.unit_code, l.paper_item_number, l.description,
  l.brand, l.model, l.identifying_features, l.condition, l.quantity, l.price_cents as line_price_cents,
  u.unit_id, u.stock_status, u.sold_at, u.disposed_at, u.disposal_details, u.disposal_staff,
  u.disposal_recipient, u.sale_reference, u.buyer_name, u.buyer_phone,
  exists (select 1 from public.purchase_documents d where d.purchase_id = p.id
    and d.category = 'identity' and d.ready_at is not null and d.archived_reason is null) as has_identity_copy,
  exists (select 1 from public.purchase_documents d where d.purchase_id = p.id
    and d.category = 'signed_form' and d.ready_at is not null and d.archived_reason is null) as has_signed_form
from public.purchases p
left join public.purchase_lines l on l.purchase_id = p.id and l.void_reason is null
left join public.purchase_unit_register u on u.purchase_id = p.id and u.line_id = l.id
  and (u.released_at is null or p.void_reason is not null);

revoke all on public.purchase_register_entries from public, anon, authenticated;
grant select on public.purchase_register_entries to authenticated;

-- The operator backup uses the project's server key with an explicit read
-- surface. The browser still uses the restricted policies above.
grant select on public.purchase_access, public.purchase_sellers, public.purchases,
  public.purchase_lines, public.purchase_units, public.purchase_payments, public.purchase_documents,
  public.purchase_forms, public.purchase_audit, public.purchase_register_entries
to service_role;

-- The encrypted off-site archive has a dedicated read-only identity with no
-- staff profile. It cannot see the customer database or operate OPS.
create table app.purchase_backup_readers (
  user_id uuid primary key references auth.users(id) on delete cascade
);
revoke all on app.purchase_backup_readers from public, anon, authenticated;
create function app.is_purchase_backup_reader() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.purchase_backup_readers where user_id = (select auth.uid()))
$$;
revoke all on function app.is_purchase_backup_reader() from public, anon, authenticated;
grant execute on function app.is_purchase_backup_reader() to authenticated;

create policy purchase_archive_documents_read on public.purchase_documents for select to authenticated
  using ((select app.is_purchase_backup_reader()));

create function app.purchase_archive_manifest() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_purchase_backup_reader() then
    raise exception using errcode = '42501', message = 'Purchase archive access required.';
  end if;
  return jsonb_build_object(
    'version', 1,
    'sellers', coalesce((select jsonb_agg(to_jsonb(s) order by id) from public.purchase_sellers s), '[]'::jsonb),
    'purchases', coalesce((select jsonb_agg(to_jsonb(p) order by id) from public.purchases p), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by id) from public.purchase_lines l), '[]'::jsonb),
    'units', coalesce((select jsonb_agg(to_jsonb(u) order by line_id, unit_id) from public.purchase_units u), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) order by id) from public.purchase_payments p), '[]'::jsonb),
    'forms', coalesce((select jsonb_agg(to_jsonb(f) order by id) from public.purchase_forms f), '[]'::jsonb),
    'documents', coalesce((select jsonb_agg(to_jsonb(d) order by id) from public.purchase_documents d), '[]'::jsonb),
    'audit', coalesce((select jsonb_agg(to_jsonb(a) order by happened_at, id) from public.purchase_audit a), '[]'::jsonb),
    'register', coalesce((select jsonb_agg(to_jsonb(r) order by purchase_id, line_id, unit_id) from public.purchase_register_entries r), '[]'::jsonb)
  );
end
$$;

create function public.purchase_archive_manifest() returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.purchase_archive_manifest() $$;
revoke all on function app.purchase_archive_manifest(), public.purchase_archive_manifest() from public, anon, authenticated;
grant execute on function app.purchase_archive_manifest(), public.purchase_archive_manifest() to authenticated;

create policy purchase_archive_objects_read on storage.objects for select to authenticated using (
  bucket_id = 'purchase-evidence-backups' and (select app.is_purchase_backup_reader())
    and exists (select 1 from public.purchase_documents d where d.object_key = storage.objects.name and d.ready_at is not null)
);
