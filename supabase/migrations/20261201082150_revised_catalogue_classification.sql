-- Keep category and subcategory IDs for labels that still describe the same
-- group. Retire obsolete choices only after moving their references.
set local lock_timeout = '3s';
lock table public.items, public.lead_interests in share row exclusive mode;

update public.categories c set name=m.name from (values
  ('tables-desks','Tables'),('decor-textiles','Décor & Home Accessories'),
  ('appliances-electronics','Household Appliances'),('refrigeration','Fridges, Freezers & Cooling'),
  ('preparation','Food Preparation & Packaging')
) m(slug,name) where c.slug=m.slug;

insert into public.categories(slug,name,icon,position,division_id,active)
select m.slug,m.name,m.icon,m.position,d.id,true from (values
  ('homestaging','office-furniture','Office Furniture & Accessories','solar:table-linear',17),
  ('homestaging','general-household-goods','General Household Goods','solar:box-linear',18),
  ('industrial-kitchen','extraction-ventilation','Extraction & Ventilation','solar:box-linear',19),
  ('industrial-kitchen','shop-retail-equipment','Shop & Retail Equipment','solar:box-linear',20)
) m(division,slug,name,icon,position) join public.divisions d on d.slug=m.division;

update public.subcategories s set name=m.name from (values
  ('tables-folding','Folding & Trestle Tables'),
  ('seating-dining-chairs','Dining & Restaurant Chairs'),('seating-stools','Stools & Bar Chairs'),
  ('beds-frames','Beds, Bases & Headboards'),('cooking-ovens-combis','Ovens & Microwaves'),
  ('cooking-grills','Grills, Griddles & Presses'),('cooking-other','Other Cooking Equipment'),
  ('refrigeration-ice','Ice & Ice-Cream Machines'),('preparation-mixers','Mixers & Food Processors'),
  ('preparation-meat','Slicers & Meat Preparation'),('preparation-wrapping','Packaging Equipment'),
  ('warming-food','Food Warming & Holding'),('warming-displays','Food Displays'),
  ('wash-up-cleaning','Cleaning, Safety & Waste'),('storage-tables','Work Tables & Equipment Stands'),
  ('storage-shelving','Shelving & Cabinets')
) m(slug,name) where s.slug=m.slug;

insert into public.subcategories(category_id,slug,name,position,active)
select c.id,m.slug,m.name,m.position,true from (values
  ('tables-desks','tables-restaurant-cafe','Restaurant & Café Tables',6),
  ('tables-desks','tables-outdoor-patio','Outdoor & Patio Tables',7),
  ('seating','seating-outdoor-patio','Outdoor & Patio Seating',6),
  ('beds-bedroom','beds-bedside-tables','Bedside Tables',3),
  ('beds-bedroom','beds-dressing-tables','Dressing Tables',4),
  ('office-furniture','office-desks','Desks & Office Tables',1),
  ('office-furniture','office-reception','Reception Desks & Counters',2),
  ('office-furniture','office-chairs','Office Chairs',3),
  ('office-furniture','office-storage','Office Storage & Lockers',4),
  ('office-furniture','office-accessories','Office Accessories',5)
) m(category,slug,name,position) join public.categories c on c.slug=m.category;

create temporary table category_moves(old_sub text primary key, category text not null, subcategory text, tag text not null) on commit drop;
insert into category_moves values
  ('tables-desks','office-furniture','office-desks','Desk'),
  ('home-office-storage','office-furniture','office-storage','Office storage'),
  ('beds-headboards','beds-bedroom','beds-frames','Headboard'),
  ('beds-camping','beds-bedroom','beds-mattresses','Foam & camping mattress'),
  ('beds-bedsides','beds-bedroom',null,'Bedside & dressing tables'),
  ('decor-mirrors-art','decor-textiles',null,'Mirrors & wall art'),
  ('decor-lighting','decor-textiles',null,'Lighting'),
  ('decor-soft-furnishing','decor-textiles',null,'Soft furnishings'),
  ('decor-items','decor-textiles',null,'Decorative items'),
  ('decor-household','general-household-goods',null,'Household goods'),
  ('appliances-kitchen','appliances-electronics',null,'Kitchen appliances'),
  ('appliances-laundry','appliances-electronics',null,'Laundry appliances'),
  ('appliances-small','appliances-electronics',null,'Small appliances'),
  ('electronics-tv-audio','appliances-electronics',null,'TVs & audio'),
  ('electronics-computers','appliances-electronics',null,'Computers & accessories'),
  ('outdoor-furniture','outdoor-garden',null,'Outdoor furniture'),
  ('outdoor-braais','outdoor-garden',null,'Braais'),
  ('outdoor-umbrellas','outdoor-garden',null,'Umbrellas'),
  ('outdoor-garden-items','outdoor-garden',null,'Garden items'),
  ('fitness-cardio','gym-fitness',null,'Cardio machines'),
  ('fitness-weights','gym-fitness',null,'Weights & benches'),
  ('fitness-strength','gym-fitness',null,'Strength machines'),
  ('fitness-accessories','gym-fitness',null,'Fitness accessories'),
  ('cooking-rotisseries','cooking','cooking-other','Rotisserie'),
  ('cooking-dough','preparation',null,'Dough equipment'),
  ('refrigeration-prep','refrigeration','refrigeration-under-counter','Prep fridge'),
  ('refrigeration-cold-rooms','refrigeration',null,'Cold room'),
  ('preparation-slicers','preparation',null,'Slicers & food processors'),
  ('preparation-blenders','preparation','preparation-mixers','Blenders & juicers'),
  ('preparation-scales','preparation',null,'Scales'),
  ('preparation-other','preparation',null,'Other preparation equipment'),
  ('warming-bain-maries','warming-serving','warming-food','Bain marie'),
  ('warming-chip-dumps','warming-serving','warming-food','Chip warmer'),
  ('warming-buffet','warming-serving','warming-displays','Serving & buffet equipment'),
  ('beverage-coffee','coffee-beverage',null,'Coffee machines & grinders'),
  ('beverage-urns','coffee-beverage',null,'Urns & water boilers'),
  ('beverage-dispensers','coffee-beverage',null,'Drink dispensers'),
  ('beverage-other','coffee-beverage',null,'Other beverage equipment'),
  ('kitchenware-cookware','kitchenware-accessories',null,'Cookware & baking trays'),
  ('kitchenware-utensils','kitchenware-accessories',null,'Utensils'),
  ('kitchenware-crockery','kitchenware-accessories',null,'Crockery, cutlery & glassware'),
  ('kitchenware-containers','kitchenware-accessories',null,'Food containers & pans'),
  ('kitchenware-extraction','extraction-ventilation',null,'Extraction & ventilation'),
  ('kitchenware-parts','kitchenware-accessories',null,'Parts & accessories');

-- Include any custom choices in categories that now use tags alone.
insert into category_moves(old_sub,category,subcategory,tag)
select s.slug,c.slug,null,s.name from public.subcategories s
join public.categories c on c.id=s.category_id where s.active and c.slug in (
  'decor-textiles','appliances-electronics','outdoor-garden','gym-fitness','coffee-beverage','kitchenware-accessories'
) on conflict(old_sub) do nothing;

-- Older categories still have historical lookup IDs. Active listings and
-- interests move without changing product, tag or order identities.
create temporary table catalogue_sources on commit drop as
select 'item'::text kind,i.id,c.slug category,s.slug subcategory,lower(extensions.unaccent(i.title)) words
from public.items i join public.categories c on c.id=i.category_id left join public.subcategories s on s.id=i.subcategory_id
union all
select 'interest',i.id,c.slug,s.slug,lower(extensions.unaccent(i.description))
from public.lead_interests i join public.categories c on c.id=i.category_id left join public.subcategories s on s.id=i.subcategory_id;

-- Match whole product terms. Use the old classification if the name is
-- inconclusive. Splits with no evidence keep their parent and the original tag.
create temporary table category_rules(priority integer, categories text[], old_sub text,
  pattern text, category text, subcategory text) on commit drop;
insert into category_rules values
  (100,array['tables-desks','wardrobes-storage'],null,'\mreception[ -]+(desks?|counters?)\M','office-furniture','office-reception'),
  (100,array['seating','wardrobes-storage'],null,'\m(office|executive|desk|task)[ -]+chairs?\M','office-furniture','office-chairs'),
  (90,array['tables-desks'],null,'\m(desks?|office[ -]+tables?)\M','office-furniture','office-desks'),
  (90,array['wardrobes-storage'],null,'\mgarment[ -]+rails?\M','wardrobes-storage',null),
  (90,array['tables-desks','outdoor-garden'],null,'\m(outdoor|patio|garden)\M.*\mtables?\M','tables-desks','tables-outdoor-patio'),
  (85,array['tables-desks'],null,'\m(restaurant|cafe)\M.*\mtables?\M','tables-desks','tables-restaurant-cafe'),
  (90,array['seating','outdoor-garden'],null,'\m(outdoor|patio|garden)\M.*\m(chairs?|benches|bench|sofas?|seating|stools?)\M','seating','seating-outdoor-patio'),
  (85,array['outdoor-garden'],'outdoor-furniture','\mtables?\M','tables-desks','tables-outdoor-patio'),
  (85,array['outdoor-garden'],'outdoor-furniture','\m(chairs?|benches|bench|sofas?|seating|stools?)\M','seating','seating-outdoor-patio'),
  (90,array['beds-bedroom'],'beds-bedsides','\mbedside\M','beds-bedroom','beds-bedside-tables'),
  (90,array['beds-bedroom'],'beds-bedsides','\m(dressing|vanity)\M','beds-bedroom','beds-dressing-tables'),
  (90,array['decor-textiles'],'decor-household','\m(mirrors?|wall art|lighting|lamps?|rugs?|curtains?|cushions?|ornaments?|room dividers?)\M','decor-textiles',null),
  (100,array['cooking'],null,'\m(dough mixers?|stand mixers?|spiral mixers?)\M','preparation','preparation-mixers'),
  (95,array['cooking'],null,'\m(dough (sheeters?|rollers?|dividers?|provers?|proofers?)|proofing cabinets?|dough preparation)\M','preparation',null),
  (90,array['cooking'],null,'\m(rotisseries?|tilting pans?|bratt pans?)\M','cooking','cooking-other'),
  (90,array['cooking'],null,'\m(salamanders?|sandwich press(es)?|panini press(es)?|waffle makers?)\M','cooking','cooking-grills'),
  (90,array['cooking'],null,'\mmicrowaves?\M','cooking','cooking-ovens-combis'),
  (100,array['refrigeration'],null,'\mcold rooms?\M','refrigeration',null),
  (95,array['refrigeration'],null,'\m(saladettes?|prep fridges?|refrigerated prep)\M','refrigeration','refrigeration-under-counter'),
  (90,array['refrigeration'],null,'\mice[ -]+cream (machines?|makers?)\M','refrigeration','refrigeration-ice'),
  (95,array['preparation'],null,'\m(wrapping|wrappers?|sealers?|sealing|packaging)\M','preparation','preparation-wrapping'),
  (90,array['preparation'],null,'\m(mixers?|food processors?|blenders?|juicers?)\M','preparation','preparation-mixers'),
  (90,array['preparation'],null,'\m(slicers?|mincers?|meat (saws?|grinders?)|sausage fillers?)\M','preparation','preparation-meat'),
  (90,array['preparation'],null,'\mscales?\M','preparation',null),
  (100,array['warming-serving'],null,'\m(bain[ -]?maries?|chips? (warmers?|dumps?)|food warmers?|hot pass(es)?|heated cabinets?|warming (drawers?|cabinets?))\M','warming-serving','warming-food'),
  (100,array['warming-serving'],null,'\m(refrigerated|chilled) (displays?|showcases?)\M','refrigeration','refrigeration-display'),
  (95,array['warming-serving'],null,'\m(displays?|showcases?)\M','warming-serving','warming-displays'),
  (90,array['wash-up'],null,'\m((grease|fat) traps?|wet[ -]floor signs?)\M','wash-up','wash-up-cleaning'),
  (90,array['kitchenware-accessories'],null,'\m(extraction|extractors?|ventilation|extractor fans?|extraction canopies|ducting)\M','extraction-ventilation',null),
  (90,array['storage','kitchenware-accessories'],null,'\m(retail (shelving|display cabinets?)|shop (counters?|fittings))\M','shop-retail-equipment',null);

create temporary table catalogue_results on commit drop as
with hits as (
  select source.*,rule.priority,rule.category target_category,rule.subcategory target_subcategory,
    max(rule.priority) over(partition by source.kind,source.id) best
  from catalogue_sources source join category_rules rule on source.category=any(rule.categories)
    and (rule.old_sub is null or rule.old_sub=source.subcategory) and source.words~rule.pattern
), certain as (
  select kind,id,min(target_category) category,min(target_subcategory) subcategory
  from hits where priority=best group by kind,id
  having count(distinct (target_category,target_subcategory))=1
)
select source.*,
  case when certain.id is not null then certain.category else coalesce(m.category,source.category) end as new_category,
  case when certain.id is not null then certain.subcategory when m.old_sub is not null then m.subcategory else source.subcategory end as new_subcategory,
  m.tag as previous_type
from catalogue_sources source
left join certain on certain.kind=source.kind and certain.id=source.id
left join category_moves m on m.old_sub=source.subcategory;

update public.items i set category_id=c.id,subcategory_id=s.id
from catalogue_results move join public.categories c on c.slug=move.new_category
left join public.subcategories s on s.slug=move.new_subcategory and s.category_id=c.id
where move.kind='item' and i.id=move.id and (i.category_id,i.subcategory_id) is distinct from (c.id,s.id);

update public.lead_interests i set category_id=c.id,subcategory_id=s.id
from catalogue_results move join public.categories c on c.slug=move.new_category
left join public.subcategories s on s.slug=move.new_subcategory and s.category_id=c.id
where move.kind='interest' and i.id=move.id and (i.category_id,i.subcategory_id) is distinct from (c.id,s.id);

update public.subcategories set active=false where slug in (select old_sub from category_moves);

-- Seed reusable tags. Attach tags to existing products when the recorded type
-- or a specific name supports the classification.
create temporary table category_tags(category text, tag text, pattern text) on commit drop;
insert into category_tags values
 ('tables-desks','Two-seater','\m(two|2)[ -]*seaters?\M'),('tables-desks','Four-seater','\m(four|4)[ -]*seaters?\M'),
 ('tables-desks','Six-seater','\m(six|6)[ -]*seaters?\M'),('wardrobes-storage','Garment rail','\mgarment[ -]+rails?\M'),
 ('beds-bedroom','Headboard','\mheadboards?\M'),('beds-bedroom','Foam & camping mattress','\m(foam|camping)\s+mattress'),
 ('decor-textiles','Mirrors','\mmirrors?\M'),('decor-textiles','Wall art','\m(wall art|paintings?)\M'),
 ('decor-textiles','Lighting','\m(lamps?|lighting|pendants?|chandeliers?)\M'),('decor-textiles','Rugs','\mrugs?\M'),
 ('decor-textiles','Curtains','\mcurtains?\M'),('decor-textiles','Cushions','\mcushions?\M'),
 ('decor-textiles','Decorative items','\m(ornaments?|vases?|decorative)\M'),('decor-textiles','Room dividers','\mroom dividers?\M'),
 ('appliances-electronics','Fridges','\m(fridges?|refrigerators?)\M'),('appliances-electronics','Freezers','\mfreezers?\M'),
 ('appliances-electronics','Ovens','\movens?\M'),('appliances-electronics','Microwaves','\mmicrowaves?\M'),
 ('appliances-electronics','Washing machines','\mwashing machines?\M'),('appliances-electronics','Dryers','\m(tumble dryers?|dryers?)\M'),
 ('appliances-electronics','Dishwashers','\mdishwashers?\M'),('appliances-electronics','Vacuum cleaners','\mvacuum cleaners?\M'),
 ('appliances-electronics','Electronics','\m(tvs?|televisions?|speakers?|laptops?|computers?|monitors?)\M'),
 ('outdoor-garden','Braais','\m(braais?|barbecues?|bbqs?)\M'),('outdoor-garden','Umbrellas','\m(umbrellas?|parasols?)\M'),
 ('outdoor-garden','Pools','\mpools?\M'),('outdoor-garden','Garden items','\m(garden (tools?|items?)|planters?|lawnmowers?)\M'),
 ('gym-fitness','Cardio machines','\m(treadmills?|spin bikes?|exercise bikes?|ellipticals?|rowing machines?)\M'),
 ('gym-fitness','Weights & benches','\m(weights?|dumbbells?|barbells?|weight benches?)\M'),
 ('gym-fitness','Strength machines','\m(strength|multi[ -]?gyms?|leg press|cable machines?)\M'),
 ('gym-fitness','Fitness accessories','\m(yoga|exercise mats?|resistance bands?)\M'),
 ('cooking','Rotisserie','\mrotisseries?\M'),('cooking','Bratt pan','\m(bratt|tilting) pans?\M'),
 ('cooking','Salamander','\msalamanders?\M'),('cooking','Sandwich press','\m(sandwich|panini) press(es)?\M'),
 ('cooking','Waffle maker','\mwaffle makers?\M'),
 ('refrigeration','Prep fridge','\m(saladettes?|prep fridges?|refrigerated prep)\M'),
 ('refrigeration','Cold room','\mcold rooms?\M'),
 ('preparation','Dough equipment','\m(dough|proofing cabinets?)\M'),('preparation','Mixer','\mmixers?\M'),
 ('preparation','Food processor','\mfood processors?\M'),('preparation','Slicer','\mslicers?\M'),
 ('preparation','Mincer','\m(mincers?|meat grinders?)\M'),('preparation','Meat saw','\mmeat saws?\M'),
 ('preparation','Blender','\mblenders?\M'),('preparation','Juicer','\mjuicers?\M'),
 ('preparation','Scales','\mscales?\M'),('preparation','Wrapping machine','\m(wrapping|wrappers?)\M'),
 ('preparation','Sealing machine','\m(sealing|sealers?)\M'),
 ('warming-serving','Bain marie','\mbain[ -]?maries?\M'),('warming-serving','Chip warmer','\mchips? (warmers?|dumps?)\M'),
 ('warming-serving','Food warmer','\mfood warmers?\M'),('warming-serving','Hot pass','\mhot pass(es)?\M'),
 ('warming-serving','Heated cabinet','\m(heated|warming) cabinets?\M'),('warming-serving','Heated display','\mheated (displays?|showcases?)\M'),
 ('coffee-beverage','Coffee machines','\m(coffee machines?|espresso machines?)\M'),('coffee-beverage','Coffee grinders','\m(coffee grinders?|grinders?)\M'),
 ('coffee-beverage','Urns','\murns?\M'),('coffee-beverage','Water boilers','\mwater boilers?\M'),
 ('coffee-beverage','Drink dispensers','\m(drinks?|juice|beverage) dispensers?\M'),
 ('coffee-beverage','Slush machines','\mslush machines?\M'),('coffee-beverage','Beverage equipment','\mbeverage equipment\M'),
 ('wash-up','Grease trap','\m(grease|fat) traps?\M'),('wash-up','Wet-floor sign','\mwet[ -]floor signs?\M'),
 ('kitchenware-accessories','Cookware','\m(cookware|saucepans?|pots?)\M'),('kitchenware-accessories','Baking trays','\mbaking trays?\M'),
 ('kitchenware-accessories','Utensils','\mutensils?\M'),('kitchenware-accessories','Crockery','\m(crockery|plates?|bowls?)\M'),
 ('kitchenware-accessories','Cutlery','\mcutlery\M'),('kitchenware-accessories','Glassware','\mglassware\M'),
 ('kitchenware-accessories','Inserts','\m(inserts?|gastronorm)\M'),('kitchenware-accessories','Lids','\mlids?\M'),
 ('kitchenware-accessories','Fryer baskets','\mfryer baskets?\M'),('kitchenware-accessories','Delivery bags','\mdelivery bags?\M'),
 ('kitchenware-accessories','Table linen','\m(table linen|tablecloths?)\M'),('kitchenware-accessories','Parts & accessories','\m(parts?|accessories)\M'),
 ('extraction-ventilation','Canopies','\m(canopies|canopy)\M'),('extraction-ventilation','Extractor fans','\mextractor fans?\M'),
 ('extraction-ventilation','Ducting','\mducting\M'),('extraction-ventilation','Filters','\mfilters?\M'),
 ('shop-retail-equipment','Retail shelving','\m(shelving|shelves)\M'),('shop-retail-equipment','Display stands','\mdisplay stands?\M'),
 ('shop-retail-equipment','Shop counters','\mcounters?\M'),('shop-retail-equipment','Retail display cabinets','\mdisplay cabinets?\M'),
 ('shop-retail-equipment','Shop fittings','\m(shop fittings?|fittings)\M');

create temporary table catalogue_tag_links on commit drop as
select kind,id,new_category category,previous_type tag from catalogue_results where previous_type is not null
union
select move.kind,move.id,move.new_category,t.tag from catalogue_results move
join category_tags t on t.category=move.new_category and move.words~t.pattern
where move.kind='item';

with vocabulary as (
  select category,tag from category_tags
  union select category,tag from category_moves
  union select category,tag from catalogue_tag_links
)
insert into public.tags(slug,name,category_ids)
select app.slugify(v.tag),min(v.tag),array_agg(distinct c.id)
from vocabulary v join public.categories c on c.slug=v.category
group by app.slugify(v.tag)
on conflict(slug) do update set active=true,
  category_ids=(select array_agg(distinct category_id) from unnest(public.tags.category_ids||excluded.category_ids) category_id);

insert into public.item_tags(item_id,tag_id)
select link.id,t.id from catalogue_tag_links link join public.tags t on t.slug=app.slugify(link.tag)
where link.kind='item' on conflict do nothing;

-- A structured interest that used to name a narrower type keeps that criterion
-- after its selector is retired. Ordinary product tag links also stay intact.
alter table public.lead_interest_tags add column legacy_subcategory_slug text references public.subcategories(slug);
insert into public.lead_interest_tags(interest_id,tag_id,legacy_subcategory_slug)
select move.id,t.id,move.subcategory
from catalogue_results move join public.tags t on t.slug=app.slugify(move.previous_type)
where move.kind='interest' on conflict do nothing;

-- Keep the source of retained tags when staff edit the selection.
create function public.set_lead_interest_tags(p_interest_id uuid,p_tag_ids uuid[])
returns void language plpgsql security invoker set search_path='' as $$
begin
  if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
  perform 1 from public.lead_interests where id=p_interest_id for update;
  if not found then raise exception 'Customer request not found.'; end if;
  insert into public.lead_interest_tags(interest_id,tag_id)
  select p_interest_id,id from unnest(p_tag_ids) id on conflict do nothing;
  delete from public.lead_interest_tags
  where interest_id=p_interest_id and not(tag_id=any(coalesce(p_tag_ids,'{}')));
end $$;
revoke all on function public.set_lead_interest_tags(uuid,uuid[]) from public,anon;
grant execute on function public.set_lead_interest_tags(uuid,uuid[]) to authenticated;

with usage as (
  select it.tag_id,array_agg(distinct i.category_id) as ids
  from public.item_tags it join public.items i on i.id=it.item_id where i.category_id is not null group by it.tag_id
)
update public.tags t set category_ids=(select array_agg(distinct id) from unnest(t.category_ids||usage.ids) id)
from usage where t.id=usage.tag_id and not usage.ids<@t.category_ids;

-- Keep request matching specific after the visible groups are combined.
create or replace function app.catalogue_type_slugs(p_text text)
returns text[] language sql stable set search_path='' as $$
 select coalesce(array_agg(t.slug),'{}'::text[]) from (values
('cooking-ovens-combis','\m(ovens?|combis?|steamers?)\M'),
('cooking-ranges-cooktops','\m(stoves?|hobs?|cooktops?|ranges?)\M'),
('cooking-fryers-griddles','\m(fryers?)\M'),
('cooking-grills','\m(grills?|griddles?|chargrills?)\M'),
('cooking-rotisseries','\m(rotisseries?)\M'),
('cooking-dough','\m(dough|provers?|proofers?)\M'),
('refrigeration-under-counter','\m(fridges?|refrigerators?)\M'),
('refrigeration-freezers','\m(freezers?)\M'),
('refrigeration-display','\m(refrigerated|chilled|cold)\s+(display|showcase)'),
('refrigeration-prep','\m(saladettes?|prep\s+fridges?|refrigerated\s+prep)\M'),
('refrigeration-cold-rooms','\mcold\s+rooms?\M'),
('refrigeration-ice','\mice\s+(machines?|makers?)\M'),
('preparation-mixers','\m(mixers?)\M'),
('preparation-slicers','\mslicers?\M'),
('preparation-meat','\m(mincers?|meat\s+(saws?|grinders?|slicers?)|sausage)\M'),
('preparation-blenders','\m(blenders?|juicers?)\M'),
('preparation-scales','\m(scales?)\M'),
('preparation-wrapping','\m(wrapping|wrappers?|sealers?|sealing)\M'),
('warming-bain-maries','\mbain[ -]?maries?\M'),
('warming-chip-dumps','\m(chips?\s+(warmers?|dumps?)|chips?\s+dump)\M'),
('warming-displays','\m(heated|hot)\s+(displays?|showcases?)\M'),
('warming-food','\m(food\s+warmers?|warming\s+(drawers?|cabinets?))\M'),
('warming-buffet','\m(buffet|chafing|serving)\M'),
('beverage-coffee','\m(coffee|espresso|cappuccino)\M'),
('beverage-urns','\m(urns?|water\s+boilers?)\M'),
('beverage-dispensers','\m(drink|juice|beverage|slush|soda)\s+(dispensers?|machines?)\M'),
('wash-up-dishwashers','\m(dishwashers?|glasswashers?)\M'),
('wash-up-sinks','\m(sinks?|zinks?|basins?)\M'),
('wash-up-cleaning','\m(cleaning|bins?|mops?)\M'),
('storage-tables','\m(worktables?|work\s+tables?|prep\s+(tables?|counters?)|stainless\s+steel\s+tables?)\M'),
('storage-shelving','\m(shelving|shelves|cupboards?)\M'),
('storage-trolleys','\m(trolleys?|racks?)\M'),
('kitchenware-cookware','\m(cookware|baking\s+trays?|pots?|saucepans?)\M'),
('kitchenware-utensils','\m(utensils?)\M'),
('kitchenware-crockery','\m(crockery|cutlery|glassware)\M'),
('kitchenware-containers','\m(food\s+containers?|gastronorm|pans?)\M'),
('kitchenware-extraction','\m(extraction|extractors?|ventilation)\M'),
('kitchenware-parts','\m(spare\s+parts?|accessories)\M'),
('seating-sofas','\m(sofas?|couches|couch)\M'),
('seating-armchairs','\m(armchairs?|recliners?)\M'),
('seating-dining-chairs','\mchairs?\M'),
('seating-stools','\mstools?\M'),
('seating-benches','\m(benches|bench|ottomans?)\M'),
('tables-dining','\m(dining\s+(tables?|sets?)|dining\s+room\s+tables?|table\s+and\s+chair\s+sets?)\M'),
('tables-coffee','\mcoffee\s+tables?\M'),
('tables-side-console','\m(side|console|end)\s+tables?\M'),
('tables-desks','\m(desks?|workstations?)\M'),
('tables-folding','\m(folding|foldable)\s+tables?\M'),
('wardrobes-freestanding','\mwardrobes?\M'),
('wardrobes-drawers','\m(chests?|chest\s+of\s+drawers?|drawers?)\M'),
('wardrobes-shelving','\m(cabinets?|sideboards?)\M'),
('home-bookcases','\m(bookcases?|bookshelves|shelving|shelves)\M'),
('home-tv-units','\m(tv|television)\s+(units?|stands?|cabinets?)\M'),
('home-office-storage','\m(filing\s+cabinets?|office\s+storage)\M'),
('beds-frames','\m(beds?|bed\s+bases?|bed\s+frames?)\M'),
('beds-mattresses','\mmattress(es)?\M'),
('beds-camping','\m(foam|camping)\s+mattress(es)?\M'),
('beds-headboards','\mheadboards?\M'),
('beds-bedsides','\m(bedside|dressing)\s+tables?\M'),
('decor-mirrors-art','\m(mirrors?|wall\s+art|paintings?)\M'),
('decor-lighting','\m(lamps?|lighting|pendants?|chandeliers?)\M'),
('decor-soft-furnishing','\m(rugs?|curtains?|cushions?)\M'),
('decor-items','\m(vases?|ornaments?|decorative)\M'),
('decor-household','\m(household|homeware|kitchenware)\M'),
('appliances-kitchen','\m(microwaves?|toasters?|kettles?|domestic\s+(fridges?|ovens?))\M'),
('appliances-laundry','\m(washing\s+machines?|tumble\s+dryers?|laundry)\M'),
('appliances-small','\m(vacuum\s+cleaners?|irons?|fans?)\M'),
('electronics-tv-audio','\m(tvs?|televisions?|speakers?|stereos?|amplifiers?)\M'),
('electronics-computers','\m(computers?|desktops?|laptops?|keyboards?|monitors?|printers?|mice)\M'),
('outdoor-furniture','\m(patio|garden\s+furniture|outdoor\s+(tables?|chairs?|furniture))\M'),
('outdoor-braais','\m(braais?|barbecues?|bbqs?)\M'),
('outdoor-umbrellas','\m(umbrellas?|parasols?)\M'),
('outdoor-garden-items','\m(planters?|garden\s+(tools?|items?)|lawnmowers?)\M'),
('fitness-cardio','\m(treadmills?|spin\s+bikes?|exercise\s+(bikes?|steppers?)|steppers?|ellipticals?|rowing\s+machines?)\M'),
('fitness-weights','\m(weights?|dumbbells?|barbells?|weight\s+benches?)\M'),
('fitness-strength','\m(strength|multi[ -]?gyms?|leg\s+press|cable\s+machines?)\M'),
('fitness-accessories','\m(yoga|fitness\s+accessories|exercise\s+mats?|resistance\s+bands?)\M'),
('cooking-microwaves','\mmicrowaves?\M'),
('cooking-bratt-pans','\m(bratt|tilting) pans?\M'),
('cooking-presses','\m(salamanders?|(sandwich|panini) press(es)?|waffle makers?)\M'),
('refrigeration-ice-cream','\mice[ -]+cream (machines?|makers?)\M'),
('preparation-food-processors','\mfood processors?\M'),
('warming-holding','\m(hot pass(es)?|heated cabinets?)\M'),
('warming-food-displays','\m(food displays?|unheated displays?)\M'),
('tables-restaurant-cafe','\m(restaurant|cafe)\M.*\mtables?\M'),
('tables-outdoor-patio','\m(outdoor|patio|garden)\M.*\mtables?\M'),
('seating-outdoor-patio','\m(outdoor|patio|garden)\M.*\m(chairs?|benches|bench|sofas?|seating|stools?)\M'),
('office-reception','\mreception[ -]+(desks?|counters?)\M'),
('office-desks','\moffice[ -]+tables?\M'),
('office-chairs','\m(office|executive|desk|task)[ -]+chairs?\M'),
('office-storage','\m(office[ -]+lockers?|filing[ -]+cabinets?)\M'),
('office-accessories','\m(whiteboards?|office accessories)\M'),
('beds-bedside-tables','\mbedside tables?\M'),
('beds-dressing-tables','\m(dressing tables?|vanity tables?)\M'),
('wardrobes-garment-rails','\mgarment rails?\M'),
('decor-room-dividers','\mroom dividers?\M'),
('outdoor-pools','\mpools?\M'),
('shop-shelving','\mretail (shelving|shelves)\M'),
('shop-displays','\m(retail display cabinets?|display stands?)\M'),
('shop-fittings','\mshop (counters?|fittings)\M')
 ) t(slug,pattern) where lower(extensions.unaccent(coalesce(p_text,''))) ~ t.pattern
$$;

create function app.specific_catalogue_types(p_text text)
returns text[] language sql stable set search_path='' as $$
  with types as (select app.catalogue_type_slugs(p_text) keys)
  select array(select key from types,unnest(keys) key where not (
    (key='electronics-computers' and 'tables-desks'=any(keys))
    or (key='tables-desks' and (keys&&array['office-reception','office-chairs']))
    or (key='seating-dining-chairs' and (keys&&array['office-chairs','seating-outdoor-patio']))
    or (key='beds-bedsides' and (keys&&array['beds-bedside-tables','beds-dressing-tables']))
    or (key='beds-mattresses' and 'beds-camping'=any(keys))
    or (key='refrigeration-under-counter' and 'refrigeration-prep'=any(keys))
  ))
$$;

create function app.catalogue_leaf_types(p_key text)
returns text[] language sql immutable set search_path='' as $$
  select case p_key
    when 'office-desks' then array[p_key,'tables-desks']
    when 'office-storage' then array[p_key,'home-office-storage']
    when 'beds-frames' then array[p_key,'beds-headboards']
    when 'beds-mattresses' then array[p_key,'beds-camping']
    when 'cooking-ovens-combis' then array[p_key,'cooking-microwaves']
    when 'cooking-other' then array[p_key,'cooking-rotisseries','cooking-bratt-pans']
    when 'cooking-grills' then array[p_key,'cooking-presses']
    when 'refrigeration-under-counter' then array[p_key,'refrigeration-prep']
    when 'refrigeration-ice' then array[p_key,'refrigeration-ice-cream']
    when 'preparation-mixers' then array[p_key,'preparation-blenders','preparation-food-processors','cooking-dough']
    when 'preparation-meat' then array[p_key,'preparation-slicers']
    when 'warming-food' then array[p_key,'warming-bain-maries','warming-chip-dumps','warming-holding']
    when 'warming-displays' then array[p_key,'warming-buffet','warming-food-displays']
    else array[p_key] end
$$;
revoke all on function app.specific_catalogue_types(text),app.catalogue_leaf_types(text) from public,anon;
grant execute on function app.specific_catalogue_types(text),app.catalogue_leaf_types(text) to authenticated,service_role;

create or replace function app.request_matches_item(w public.lead_interests,i public.items)
returns boolean language plpgsql stable set search_path='' as $$
declare wanted text[]; actual text[]; item_type text; declared text[]; original public.items; item_text text; requirement record; phrase text[];
begin
 if not w.active or i.deleted_at is not null then return false; end if;
 if w.item_id=i.id then return false; end if;
 if w.subcategory_id is not null and w.subcategory_id is distinct from i.subcategory_id then return false; end if;
 if w.budget_max_cents is not null and (i.list_price_cents is null or i.list_price_cents>w.budget_max_cents) then return false; end if;
 if w.min_grade is not null and (i.condition_grade is null or i.condition_grade>w.min_grade) then return false; end if;
 wanted:=app.specific_catalogue_types(w.description);
 actual:=app.specific_catalogue_types(regexp_replace(i.title,'\s+for\s+.*$','','i'));
 select s.slug into item_type from public.subcategories s where s.id=i.subcategory_id;
 if item_type is not null then
   declared:=app.catalogue_leaf_types(item_type);
   if cardinality(actual)>0 then
     if not actual && declared then return false; end if;
     actual:=array(select key from unnest(actual) key where key=any(declared));
   elsif cardinality(declared)=1 then
     actual:=declared;
   end if;
 end if;
 if item_type in ('tables-outdoor-patio','seating-outdoor-patio') then
   actual:=array_append(actual,'outdoor-furniture');
 end if;
 if w.category_id is not null and w.category_id is distinct from i.category_id
   and not (item_type is not null and item_type in ('tables-outdoor-patio','seating-outdoor-patio')
     and exists(select 1 from public.lead_interest_tags where interest_id=w.id and legacy_subcategory_slug='outdoor-furniture'))
 then return false; end if;
 if exists(select 1 from public.lead_interest_tags t where t.interest_id=w.id
    and not exists(select 1 from public.item_tags it where it.item_id=i.id and it.tag_id=t.tag_id)
    and not coalesce(actual && case t.legacy_subcategory_slug
      when 'beds-bedsides' then array['beds-bedsides','beds-bedside-tables','beds-dressing-tables']
      when 'preparation-slicers' then array['preparation-slicers','preparation-food-processors']
      when 'home-office-storage' then array['home-office-storage','office-storage']
      when 'tables-desks' then array['tables-desks','office-desks','office-reception']
      when 'decor-household' then array['decor-household'] ||
        array(select key from unnest(wanted) key where key in ('decor-mirrors-art','decor-lighting','decor-soft-furnishing','decor-items','decor-room-dividers'))
      else array[t.legacy_subcategory_slug] end, false)) then return false; end if;
 if cardinality(wanted)>0 then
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

update public.outreach_messages m set state='skipped',skipped_reason='No longer meets the customer request.'
from public.lead_interests w,public.items i
where m.state='queued' and m.interest_id=w.id and m.item_id=i.id and not app.request_matches_item(w,i);
notify pgrst,'reload schema';
