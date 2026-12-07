-- OPS creates a draft called Untitled item before asking for the details.
-- Give that draft's first public page an address based on the finished title.
create or replace function app.items_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.sku := coalesce(nullif(btrim(new.sku), ''), app.next_sku());
    new.slug := app.unique_slug(coalesce(nullif(btrim(new.slug), ''), new.title), null);
    new.created_by := coalesce(new.created_by, (select auth.uid()));
  else
    if old.published_at is not null then
      new.slug := old.slug;
    elsif new.published_at is not null
        and new.slug = old.slug
        and old.slug ~ '^untitled-item(-[0-9]+)?$'
        and not exists (
          select 1 from public.activity_log
          where entity = 'item' and entity_id = old.id and action in ('published', 'unpublished')
        ) then
      -- An older listing can still have a placeholder address that was shared.
      new.slug := app.unique_slug(new.title, new.id);
    elsif new.title is distinct from old.title or new.slug is distinct from old.slug then
      new.slug := app.unique_slug(coalesce(nullif(btrim(new.slug), ''), new.title), new.id);
    end if;

    new.sku := old.sku;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;

  new.updated_at := now();
  return new;
end;
$$;
