-- One eligibility gate for both staff panels and queued match suggestions.
-- Scores order eligible matches; shared words or tags cannot override a refusal.
create or replace function app.request_matches_item(w public.lead_interests,i public.items)
returns boolean language plpgsql stable set search_path='' as $$
declare wanted text[]; actual text[]; item_type text; original public.items; item_text text; requirement record; phrase text[];
begin
 if not w.active or i.deleted_at is not null then return false; end if;
 if w.item_id=i.id then return false; end if;
 if w.category_id is not null and w.category_id is distinct from i.category_id then return false; end if;
 if w.subcategory_id is not null and w.subcategory_id is distinct from i.subcategory_id then return false; end if;
 if w.budget_max_cents is not null and (i.list_price_cents is null or i.list_price_cents>w.budget_max_cents) then return false; end if;
 if w.min_grade is not null and (i.condition_grade is null or i.condition_grade>w.min_grade) then return false; end if;
 if exists(select 1 from public.lead_interest_tags t where t.interest_id=w.id
    and not exists(select 1 from public.item_tags it where it.item_id=i.id and it.tag_id=t.tag_id)) then return false; end if;
 wanted:=app.catalogue_type_slugs(w.description);
 actual:=app.catalogue_type_slugs(i.title);
 select s.slug into item_type from public.subcategories s where s.id=i.subcategory_id;
 if item_type is not null and cardinality(actual)>0 then
   if not item_type=any(actual) then return false; end if;
   actual:=array[item_type];
 end if;
 -- A computer mentioned as the purpose of a desk is not the requested item.
 if 'tables-desks'=any(wanted) then wanted:=array_remove(wanted,'electronics-computers'); end if;
 if cardinality(wanted)>0 then
   if cardinality(actual)=0 then
     select array[s.slug] into actual from public.subcategories s where s.id=i.subcategory_id;
   end if;
   if not coalesce(wanted && actual,false) then return false; end if;
 elsif w.subcategory_id is null then
   if w.item_id is not null then
     select * into original from public.items where id=w.item_id;
     if original.subcategory_id is not null and original.subcategory_id is distinct from i.subcategory_id then return false; end if;
     if original.category_id is not null and original.category_id is distinct from i.category_id then return false; end if;
   elsif w.category_id is null then
     return false;
   end if;
   -- Unrecognised descriptions need actual title/brand/model evidence, rather
   -- than a material tag or an incidental word in a long item description.
   if btrim(coalesce(w.description,''))<>'' and not
     (to_tsvector('english'::regconfig,concat_ws(' ',i.title,i.brand,i.model)) @@ websearch_to_tsquery('english'::regconfig,w.description))
   then return false; end if;
 end if;
 item_text:=lower(extensions.unaccent(concat_ws(' ',i.title,i.brand,i.model,i.description,i.capacity,i.power,
    (select string_agg(t.name,' ') from public.item_tags it join public.tags t on t.id=it.tag_id where it.item_id=i.id))));
 for requirement in select * from (values
('\mgas\M'),
('\melectric(al)?\M'),
('\m(single[ -]?phase|1[ -]?phase)\M'),
('\m(three[ -]?phase|3[ -]?phase)\M'),
('\mstainless[ -]?steel\M'),
('\mwood(en)?\M'),
('\mmetal\M'),
('\mplastic\M'),
('\mfabric\M'),
('\mleather\M'),
('\mfaux[ -]?leather\M'),
('\mfold(able|ing)\M'),
('\mstackable\M'),
('\madjustable\M'),
('\m(on[ -]?wheels|wheeled)\M')
 ) r(pattern) loop
   if lower(w.description) ~ requirement.pattern then
     if lower(w.description) ~ ('\m(no|not|without)\s+' || replace(requirement.pattern,'\m','')) then
       if item_text ~ requirement.pattern then return false; end if;
     elsif item_text !~ requirement.pattern then return false;
     end if;
   end if;
 end loop;
 for phrase in select regexp_matches(lower(w.description),'([0-9]+)[ -]*(burner|door|litre|liter|grid|plate|kg)s?\M','g') loop
   if item_text !~ ('\m' || phrase[1] || '[ -]*' || phrase[2] || 's?\M') then return false; end if;
 end loop;
 return true;
end $$;
revoke all on function app.request_matches_item(public.lead_interests,public.items) from public,anon;
grant execute on function app.request_matches_item(public.lead_interests,public.items) to authenticated,service_role;


create or replace function public.match_item_to_leads(p_item_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item      public.items;
  v_doc_words text[];
  v_item_tags uuid[];
  v_queued    integer := 0;
begin
  -- Reachable two ways: a signed-in staff member changing an item's stage, and
  -- the nightly sweep running with the service key, which has no auth.uid() at
  -- all. Anyone else fails at the grant — execute is revoked from public and
  -- never given to anon.
  if (select auth.uid()) is not null and not app.is_staff() then
    raise exception 'Not permitted' using errcode = 'insufficient_privilege';
  end if;

  select * into v_item from public.items where id = p_item_id;
  if not found then return 0; end if;

  -- Three reasons not to tell anybody about this machine, all of them cheap to
  -- check and all of them embarrassing to get wrong: it is deleted, it is not
  -- on the website, or it has no price. Messaging someone about a machine they
  -- cannot look at is worse than not messaging them.
  if v_item.deleted_at is not null then return 0; end if;
  if v_item.published_at is null then return 0; end if;
  if v_item.status<>'listed' or v_item.available_quantity<1 then return 0; end if;
  if coalesce(v_item.list_price_cents, 0) <= 0 then return 0; end if;

  v_doc_words := tsvector_to_array(
    to_tsvector('english'::regconfig, concat_ws(' ',
      v_item.title, v_item.brand, v_item.model,
      v_item.description, v_item.capacity, v_item.power))
  );

  select coalesce(array_agg(tag_id), '{}'::uuid[])
    into v_item_tags
  from public.item_tags where item_id = p_item_id;

  with base as (
    select
      l.id  as lead_id,
      li.id as interest_id,
      li.description,

      -- WhatsApp first where it is available: it is where this business already
      -- talks to its customers, and in the one-tap era it costs nothing.
      case
        when app.lead_is_reachable(l, 'whatsapp') then 'whatsapp'::public.outreach_channel
        when app.lead_is_reachable(l, 'email')    then 'email'::public.outreach_channel
      end as channel,

      case
        when li.subcategory_id is not null and li.subcategory_id = v_item.subcategory_id then 50
        when li.category_id is not null and li.category_id = v_item.category_id then 30
        when cardinality(app.catalogue_type_slugs(li.description))>0 then 40
        else 0
      end as taxonomy_score,

      (select count(*)::int
         from public.lead_interest_tags lit
        where lit.interest_id = li.id and lit.tag_id = any(v_item_tags)) as shared_tags,

      (select count(*)::int
         from unnest(tsvector_to_array(li.search_vector)) as w
        where w = any(v_doc_words)) as shared_words,

      (select count(*)::int
         from public.lead_interests prev
         join public.items pi on pi.id = prev.item_id
        where prev.lead_id = l.id
          and prev.item_id is not null
          and pi.subcategory_id is not null
          and pi.subcategory_id = v_item.subcategory_id) as prior_looks

    from public.leads l
    join public.lead_interests li on li.lead_id = l.id and li.active
    where
      (app.lead_is_reachable(l, 'whatsapp') or app.lead_is_reachable(l, 'email'))
      and app.request_matches_item(li,v_item)

      -- The customer's maximum price is a hard requirement. Somebody who said "under R20 000"

      and (li.budget_max_cents is null
           or v_item.list_price_cents <= li.budget_max_cents)

      -- condition_grade is declared A, B, C, so BETTER SORTS EARLIER. "At least
      -- a B" therefore means the item's grade must be <= 'B'. It reads
      -- backwards; it is right.
      and (li.min_grade is null
           or (v_item.condition_grade is not null and v_item.condition_grade <= li.min_grade))

      -- Never pitch somebody the exact machine they already enquired about.
      and (li.item_id is null or li.item_id <> p_item_id)

      -- One pending suggestion per WANT. A delivery of six fryers still puts
      -- exactly one draft in front of staff for the person who wanted a fryer —
      -- which is what this guard has always been for — but a cold room arriving
      -- the same afternoon is a different want and gets its own draft.
      --
      -- The null branch is the compatibility case: a pending message nobody can
      -- attribute to a want still blocks the whole person, exactly as before.
      and not exists (
        select 1 from public.outreach_messages m
        where m.item_id is not null
          and m.state = 'queued'
          and (m.interest_id = li.id or (m.interest_id is null and m.lead_id = l.id)))

      -- The frequency cap, also per want. Seven days between messages about the
      -- same thing is the line between "they remembered what I wanted" and
      -- "unsubscribe"; seven days between messages about two different things
      -- is just a slow business. Newsletters carry no interest_id, so they still
      -- quiet the whole person for a week — which is the behaviour that was
      -- there before and is worth keeping.
      and not exists (
        select 1 from public.outreach_messages m
        where m.state = 'sent'
          and m.sent_at > now() - interval '7 days'
          and (m.interest_id = li.id or (m.interest_id is null and m.lead_id = l.id)))

      -- And the backstop, because "per want" is only as sane as the wants staff
      -- record. Somebody who has six interests on file is not getting six emails
      -- in a week no matter how well every one of them matches. Mirrored by
      -- OUTREACH_WEEKLY_CEILING in packages/core/src/leads.ts, which is what the
      -- ops app checks at the moment a human presses send.
      and (select count(*) from public.outreach_messages m
            where m.lead_id = l.id
              and m.state = 'sent'
              and m.sent_at > now() - interval '7 days') < 3
  ),

  ranked as (
    select
      b.*,
      b.taxonomy_score
        + b.shared_tags * 15
        -- Capped: forty shared stopwords is not four hundred points of signal.
        + least(b.shared_words * 8, 24)
        + case when b.prior_looks > 0 then 25 else 0 end
      as score
    from base b
    where b.channel is not null
  ),

  -- The floor. A bare category match scores 30 and must not clear it on its own,
  -- or every new fryer messages everybody who ever said the word "cooking".
  --
  -- DISTINCT ON is still per LEAD and not per interest, and that is deliberate:
  -- this function handles ONE machine, and one machine is one message. If two of
  -- somebody's wants both match this fryer, they hear about the fryer once, from
  -- whichever want fits it best. Two messages require two machines.
  best as (
    select distinct on (lead_id) *
    from ranked
    where score >= 40
    order by lead_id, score desc, interest_id
  )

  insert into public.outreach_messages
    (lead_id, interest_id, item_id, channel, reason, match_score)
  select
    b.lead_id,
    b.interest_id,
    p_item_id,
    b.channel,
    concat_ws(' · ',
      case
        when b.taxonomy_score = 50 then 'Wants exactly this type'
        when b.taxonomy_score = 30 then 'Wants this category'
      end,
      case when b.shared_tags > 0
        then b.shared_tags || ' matching ' ||
             case when b.shared_tags = 1 then 'feature' else 'features' end end,
      case when b.shared_words > 0 then 'their own words match this machine' end,
      case when b.prior_looks > 0 then 'looked at one like it before' end,
      case when b.description <> '' then '"' || left(b.description, 90) || '"' end
    ),
    b.score
  from best b
  -- Absorbs the repeat run, the concurrent run, and the machine this person has
  -- already been told about. See the outreach_once index.
  on conflict do nothing;

  get diagnostics v_queued = row_count;
  return v_queued;
end;
$$;

create or replace function public.leads_wanting_item(p_item_id uuid)
returns table (
  lead_id     uuid,
  interest_id uuid,
  full_name   text,
  phone       text,
  email       text,
  description text,
  score       integer,
  can_email   boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
-- The OUT parameters above share names with columns this body selects. Telling
-- plpgsql to prefer the column removes any chance of an ambiguity error at
-- runtime rather than at deploy time, which is when it would actually hurt.
#variable_conflict use_column
declare
  v_item      public.items;
  v_doc_words text[];
  v_item_tags uuid[];
begin
  select * into v_item from public.items where id = p_item_id;
  if not found then return; end if;

  v_doc_words := tsvector_to_array(
    to_tsvector('english'::regconfig, concat_ws(' ',
      v_item.title, v_item.brand, v_item.model,
      v_item.description, v_item.capacity, v_item.power))
  );

  select coalesce(array_agg(tag_id), '{}'::uuid[])
    into v_item_tags
  from public.item_tags where item_id = p_item_id;

  return query
  with scored as (
    select
      l.id        as lead_id,
      li.id       as interest_id,
      l.full_name as full_name,
      l.phone     as phone,
      l.email     as email,
      li.description as description,
      (case
         when li.subcategory_id is not null and li.subcategory_id = v_item.subcategory_id then 50
         when li.category_id is not null and li.category_id = v_item.category_id then 30
         when cardinality(app.catalogue_type_slugs(li.description))>0 then 40
         else 0
       end
       + (select count(*)::int from public.lead_interest_tags lit
            where lit.interest_id = li.id and lit.tag_id = any(v_item_tags)) * 15
       + least((select count(*)::int from unnest(tsvector_to_array(li.search_vector)) as w
                  where w = any(v_doc_words)) * 8, 24))::integer as score,
      app.lead_is_reachable(l, 'email'::public.outreach_channel) as can_email
    from public.leads l
    join public.lead_interests li on li.lead_id = l.id and li.active
    where l.deleted_at is null and app.request_matches_item(li,v_item)
  ),
  -- One row per person, showing their strongest reason for wanting this.
  best as (
    select distinct on (s.lead_id) s.*
    from scored s
    where s.score >= 30
    order by s.lead_id, s.score desc
  )
  select b.lead_id, b.interest_id, b.full_name, b.phone, b.email,
         b.description, b.score, b.can_email
  from best b
  order by b.score desc, b.full_name;
end;
$$;

create or replace function public.stock_matching_interest(p_interest_id uuid)
returns table (
  item_id          uuid,
  title            text,
  brand            text,
  slug             text,
  list_price_cents bigint,
  condition_grade  public.condition_grade,
  score            integer,
  already_told     boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_interest public.lead_interests;
  v_want     text[];
  v_tags     uuid[];
begin
  select * into v_interest from public.lead_interests where id = p_interest_id;
  if not found then return; end if;

  v_want := tsvector_to_array(v_interest.search_vector);

  select coalesce(array_agg(tag_id), '{}'::uuid[])
    into v_tags
  from public.lead_interest_tags where interest_id = p_interest_id;

  return query
  with scored as (
    select
      i.id, i.title, i.brand, i.slug, i.list_price_cents, i.condition_grade,
      (case
         when v_interest.subcategory_id is not null
              and v_interest.subcategory_id = i.subcategory_id then 50
         when v_interest.category_id is not null
              and v_interest.category_id = i.category_id then 30
         when cardinality(app.catalogue_type_slugs(v_interest.description))>0 then 40
         else 0
       end
       + (select count(*)::int from public.item_tags it
            where it.item_id = i.id and it.tag_id = any(v_tags)) * 15
       + least((select count(*)::int
                  from unnest(tsvector_to_array(
                    to_tsvector('english'::regconfig, concat_ws(' ',
                      i.title, i.brand, i.model, i.description, i.capacity, i.power)))) as w
                 where w = any(v_want)) * 8, 24))::integer as score
    from public.items i
    where i.deleted_at is null and app.request_matches_item(v_interest,i)
      and i.published_at is not null
      and i.status = 'listed'
      and coalesce(i.list_price_cents, 0) > 0
      -- Not the machine they enquired about in the first place.
      and (v_interest.item_id is null or i.id <> v_interest.item_id)
      and (v_interest.budget_max_cents is null
           or i.list_price_cents <= v_interest.budget_max_cents)
      and (v_interest.min_grade is null
           or (i.condition_grade is not null and i.condition_grade <= v_interest.min_grade))
  )
  select
    s.id, s.title, s.brand, s.slug, s.list_price_cents, s.condition_grade, s.score,
    -- Anything but `failed` counts as told, matching the outreach_once index:
    -- a suggestion a human skipped was a decision, not a gap.
    exists (
      select 1 from public.outreach_messages m
      where m.lead_id = v_interest.lead_id
        and m.item_id = s.id
        and m.state <> 'failed'
    ) as already_told
  from scored s
  where s.score >= 30
  order by s.score desc, s.list_price_cents nulls last
  limit 12;
end;
$$;

-- Withdraw stale queued suggestions without erasing their history or sending.
update public.outreach_messages m set state='skipped',skipped_reason='No longer meets the customer request.'
from public.lead_interests w,public.items i
where m.state='queued' and m.interest_id=w.id and m.item_id=i.id and not app.request_matches_item(w,i);
notify pgrst,'reload schema';
