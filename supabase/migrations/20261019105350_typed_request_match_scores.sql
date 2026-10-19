-- A recognised item noun must be enough evidence even when only the broader
-- category was selected. Eligibility still checks every customer requirement.
do $$
declare target regprocedure; definition text; needle text; replacement text;
begin
  foreach target in array array[
    'public.match_item_to_leads(uuid)'::regprocedure,
    'public.leads_wanting_item(uuid)'::regprocedure,
    'public.stock_matching_interest(uuid)'::regprocedure
  ] loop
    definition:=pg_get_functiondef(target);
    if target='public.stock_matching_interest(uuid)'::regprocedure then
      needle:='and v_interest.category_id = i.category_id then 30';
      replacement:='and v_interest.category_id = i.category_id then case when cardinality(app.catalogue_type_slugs(v_interest.description))>0 then 40 else 30 end';
    else
      needle:='when li.category_id is not null and li.category_id = v_item.category_id then 30';
      replacement:='when li.category_id is not null and li.category_id = v_item.category_id then case when cardinality(app.catalogue_type_slugs(li.description))>0 then 40 else 30 end';
    end if;
    if position(needle in definition)=0 then raise exception 'Unexpected matching function definition: %',target; end if;
    execute replace(definition,needle,replacement);
  end loop;
end $$;
