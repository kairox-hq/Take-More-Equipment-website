-- Preserve lookup IDs and URL slugs where the meaning is unchanged.
update public.divisions set name=case slug when 'industrial-kitchen' then 'Catering Equipment' when 'homestaging' then 'Furniture & Home' end,
  blurb=case slug when 'industrial-kitchen' then 'Second-hand catering equipment.' else 'Furniture, homeware and more.' end
where slug in ('industrial-kitchen','homestaging');
create temporary table requested_categories (division text,slug text,name text,icon text,position integer) on commit drop;
insert into requested_categories values
('industrial-kitchen','cooking','Cooking & Baking','solar:fire-linear',1),
('industrial-kitchen','refrigeration','Fridges, Freezers & Ice Machines','solar:snowflake-linear',2),
('industrial-kitchen','preparation','Preparation & Packaging','solar:chef-hat-linear',3),
('industrial-kitchen','warming-serving','Warming & Serving','solar:fire-linear',4),
('industrial-kitchen','coffee-beverage','Coffee & Beverage Equipment','solar:cup-hot-linear',5),
('industrial-kitchen','wash-up','Washing & Cleaning','solar:waterdrops-linear',6),
('industrial-kitchen','storage','Tables, Shelving & Trolleys','solar:box-linear',7),
('industrial-kitchen','kitchenware-accessories','Kitchenware & Accessories','solar:box-linear',8),
('homestaging','seating','Seating','solar:armchair-linear',9),
('homestaging','tables-desks','Tables & Desks','solar:table-linear',10),
('homestaging','wardrobes-storage','Storage Furniture','solar:box-linear',11),
('homestaging','beds-bedroom','Beds & Bedroom','solar:bed-linear',12),
('homestaging','decor-textiles','Décor & Homeware','solar:palette-linear',13),
('homestaging','appliances-electronics','Appliances & Electronics','solar:monitor-linear',14),
('homestaging','outdoor-garden','Outdoor & Garden','solar:sun-linear',15),
('homestaging','gym-fitness','Gym & Fitness Equipment','solar:dumbbell-linear',16);
insert into public.categories(slug,name,icon,position,division_id,active)
select r.slug,r.name,r.icon,r.position,d.id,true from requested_categories r join public.divisions d on d.slug=r.division
on conflict(slug) do update set name=excluded.name,icon=excluded.icon,position=excluded.position,active=true;
create temporary table requested_subcategories(category text,slug text,name text,position integer) on commit drop;
insert into requested_subcategories values
('cooking','cooking-ovens-combis','Ovens',1),
('cooking','cooking-ranges-cooktops','Stoves & Hobs',2),
('cooking','cooking-fryers-griddles','Fryers',3),
('cooking','cooking-grills','Grills & Griddles',4),
('cooking','cooking-rotisseries','Rotisseries',5),
('cooking','cooking-dough','Dough Equipment',6),
('cooking','cooking-other','Other Cooking & Baking',7),
('refrigeration','refrigeration-under-counter','Fridges',1),
('refrigeration','refrigeration-freezers','Freezers',2),
('refrigeration','refrigeration-display','Refrigerated Displays',3),
('refrigeration','refrigeration-prep','Refrigerated Prep Counters',4),
('refrigeration','refrigeration-cold-rooms','Cold Rooms',5),
('refrigeration','refrigeration-ice','Ice Machines',6),
('preparation','preparation-mixers','Mixers',1),
('preparation','preparation-slicers','Slicers & Food Processors',2),
('preparation','preparation-meat','Meat Preparation',3),
('preparation','preparation-blenders','Blenders & Juicers',4),
('preparation','preparation-scales','Scales',5),
('preparation','preparation-wrapping','Wrapping & Sealing Machines',6),
('preparation','preparation-other','Other Preparation',7),
('warming-serving','warming-bain-maries','Bain Maries',1),
('warming-serving','warming-chip-dumps','Chip Warmers & Dumps',2),
('warming-serving','warming-displays','Heated Displays',3),
('warming-serving','warming-food','Food Warmers',4),
('warming-serving','warming-buffet','Serving & Buffet Equipment',5),
('coffee-beverage','beverage-coffee','Coffee Machines & Grinders',1),
('coffee-beverage','beverage-urns','Urns & Water Boilers',2),
('coffee-beverage','beverage-dispensers','Drink Dispensers',3),
('coffee-beverage','beverage-other','Other Beverage Equipment',4),
('wash-up','wash-up-dishwashers','Dishwashers & Glasswashers',1),
('wash-up','wash-up-sinks','Sinks & Basins',2),
('wash-up','wash-up-cleaning','Cleaning Equipment & Bins',3),
('storage','storage-tables','Worktables & Prep Tables',1),
('storage','storage-shelving','Shelving & Cupboards',2),
('storage','storage-trolleys','Trolleys & Racks',3),
('kitchenware-accessories','kitchenware-cookware','Cookware & Baking Trays',1),
('kitchenware-accessories','kitchenware-utensils','Utensils',2),
('kitchenware-accessories','kitchenware-crockery','Crockery, Cutlery & Glassware',3),
('kitchenware-accessories','kitchenware-containers','Food Containers & Pans',4),
('kitchenware-accessories','kitchenware-extraction','Extraction & Ventilation',5),
('kitchenware-accessories','kitchenware-parts','Parts & Accessories',6),
('seating','seating-sofas','Sofas & Couches',1),
('seating','seating-armchairs','Armchairs & Recliners',2),
('seating','seating-dining-chairs','Chairs',3),
('seating','seating-stools','Stools',4),
('seating','seating-benches','Benches & Ottomans',5),
('tables-desks','tables-dining','Dining Tables',1),
('tables-desks','tables-coffee','Coffee Tables',2),
('tables-desks','tables-side-console','Side & Console Tables',3),
('tables-desks','tables-desks','Desks',4),
('tables-desks','tables-folding','Folding Tables',5),
('wardrobes-storage','wardrobes-freestanding','Wardrobes',1),
('wardrobes-storage','wardrobes-drawers','Chests of Drawers',2),
('wardrobes-storage','wardrobes-shelving','Cabinets & Sideboards',3),
('wardrobes-storage','home-bookcases','Shelving & Bookcases',4),
('wardrobes-storage','home-tv-units','TV Units',5),
('wardrobes-storage','home-office-storage','Office Storage',6),
('beds-bedroom','beds-frames','Beds & Bases',1),
('beds-bedroom','beds-mattresses','Mattresses',2),
('beds-bedroom','beds-camping','Foam & Camping Mattresses',3),
('beds-bedroom','beds-headboards','Headboards',4),
('beds-bedroom','beds-bedsides','Bedside & Dressing Tables',5),
('decor-textiles','decor-mirrors-art','Mirrors & Wall Art',1),
('decor-textiles','decor-lighting','Lamps & Lighting',2),
('decor-textiles','decor-soft-furnishing','Rugs, Curtains & Cushions',3),
('decor-textiles','decor-items','Decorative Items',4),
('decor-textiles','decor-household','Kitchen & Household Items',5),
('appliances-electronics','appliances-kitchen','Kitchen Appliances',1),
('appliances-electronics','appliances-laundry','Laundry Appliances',2),
('appliances-electronics','appliances-small','Small Appliances',3),
('appliances-electronics','electronics-tv-audio','TVs & Audio',4),
('appliances-electronics','electronics-computers','Computers & Accessories',5),
('outdoor-garden','outdoor-furniture','Outdoor Furniture',1),
('outdoor-garden','outdoor-braais','Braais',2),
('outdoor-garden','outdoor-umbrellas','Umbrellas',3),
('outdoor-garden','outdoor-garden-items','Garden Items',4),
('gym-fitness','fitness-cardio','Cardio Machines',1),
('gym-fitness','fitness-weights','Weights & Benches',2),
('gym-fitness','fitness-strength','Strength Machines',3),
('gym-fitness','fitness-accessories','Fitness Accessories',4);
insert into public.subcategories(category_id,slug,name,position,active)
select c.id,r.slug,r.name,r.position,true from requested_subcategories r join public.categories c on c.slug=r.category
on conflict(slug) do update set name=excluded.name,position=excluded.position,active=true;

-- Known item nouns only: 'desk' never matches 'desktop'. Used both when
-- moving legacy catalogue rows and when comparing a customer's request.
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
('preparation-slicers','\m(slicers?|food\s+processors?)\M'),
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
('fitness-accessories','\m(yoga|fitness\s+accessories|exercise\s+mats?|resistance\s+bands?)\M')
 ) t(slug,pattern) where lower(extensions.unaccent(coalesce(p_text,''))) ~ t.pattern
$$;
revoke all on function app.catalogue_type_slugs(text) from public,anon;
grant execute on function app.catalogue_type_slugs(text) to authenticated,service_role;

-- Merged or split legacy types: preserve every row, then retire old options.
create temporary table legacy_type_map(old_slug text,new_slug text) on commit drop;
insert into legacy_type_map values
 ('bakery-deck-ovens','cooking-ovens-combis'),('bakery-dough','cooking-dough'),('bakery-provers','cooking-dough'),
 ('refrigeration-upright','refrigeration-under-counter'),('preparation-counters','storage-tables'),
 ('wash-up-glasswashers','wash-up-dishwashers'),('lighting-floor','decor-lighting'),('lighting-ceiling','decor-lighting'),('lighting-table','decor-lighting'),('decor-rugs','decor-soft-furnishing');
update public.items i set category_id=n.category_id,subcategory_id=n.id
from legacy_type_map m join public.subcategories o on o.slug=m.old_slug join public.subcategories n on n.slug=m.new_slug
where i.subcategory_id=o.id;
update public.lead_interests i set category_id=n.category_id,subcategory_id=n.id
from legacy_type_map m join public.subcategories o on o.slug=m.old_slug join public.subcategories n on n.slug=m.new_slug
where i.subcategory_id=o.id;
update public.items i set category_id=n.id,subcategory_id=null from public.categories o,public.categories n
where i.category_id=o.id and ((o.slug='bakery' and n.slug='cooking') or (o.slug='lighting' and n.slug='decor-textiles'));
update public.lead_interests i set category_id=n.id,subcategory_id=null from public.categories o,public.categories n
where i.category_id=o.id and ((o.slug='bakery' and n.slug='cooking') or (o.slug='lighting' and n.slug='decor-textiles'));

-- Reclassify only a clear noun in the item's title. Specific phrases win over
-- broad nouns; unknown titles retain their existing categorisation.
create temporary table item_type_rules(slug text,pattern text,division text,priority integer) on commit drop;
insert into item_type_rules values
('cooking-ovens-combis','\m(ovens?|combis?|steamers?)\M','industrial-kitchen',10),
('cooking-ranges-cooktops','\m(stoves?|hobs?|cooktops?|ranges?)\M','industrial-kitchen',10),
('cooking-fryers-griddles','\m(fryers?)\M','industrial-kitchen',10),
('cooking-grills','\m(grills?|griddles?|chargrills?)\M','industrial-kitchen',10),
('cooking-rotisseries','\m(rotisseries?)\M','industrial-kitchen',0),
('cooking-dough','\m(dough|provers?|proofers?)\M','industrial-kitchen',10),
('refrigeration-under-counter','\m(fridges?|refrigerators?)\M','industrial-kitchen',10),
('refrigeration-freezers','\m(freezers?)\M','industrial-kitchen',10),
('refrigeration-display','\m(refrigerated|chilled|cold)\s+(display|showcase)','industrial-kitchen',10),
('refrigeration-prep','\m(saladettes?|prep\s+fridges?|refrigerated\s+prep)\M','industrial-kitchen',0),
('refrigeration-cold-rooms','\mcold\s+rooms?\M','industrial-kitchen',10),
('refrigeration-ice','\mice\s+(machines?|makers?)\M','industrial-kitchen',10),
('preparation-mixers','\m(mixers?)\M','industrial-kitchen',10),
('preparation-slicers','\m(slicers?|food\s+processors?)\M','industrial-kitchen',10),
('preparation-meat','\m(mincers?|meat\s+(saws?|grinders?|slicers?)|sausage)\M','industrial-kitchen',10),
('preparation-blenders','\m(blenders?|juicers?)\M','industrial-kitchen',10),
('preparation-scales','\m(scales?)\M','industrial-kitchen',10),
('preparation-wrapping','\m(wrapping|wrappers?|sealers?|sealing)\M','industrial-kitchen',0),
('warming-bain-maries','\mbain[ -]?maries?\M','industrial-kitchen',10),
('warming-chip-dumps','\m(chips?\s+(warmers?|dumps?)|chips?\s+dump)\M','industrial-kitchen',0),
('warming-displays','\m(heated|hot)\s+(displays?|showcases?)\M','industrial-kitchen',10),
('warming-food','\m(food\s+warmers?|warming\s+(drawers?|cabinets?))\M','industrial-kitchen',10),
('warming-buffet','\m(buffet|chafing|serving)\M','industrial-kitchen',10),
('beverage-coffee','\m(coffee|espresso|cappuccino)\M','industrial-kitchen',10),
('beverage-urns','\m(urns?|water\s+boilers?)\M','industrial-kitchen',10),
('beverage-dispensers','\m(drink|juice|beverage|slush|soda)\s+(dispensers?|machines?)\M','industrial-kitchen',10),
('wash-up-dishwashers','\m(dishwashers?|glasswashers?)\M','industrial-kitchen',10),
('wash-up-sinks','\m(sinks?|zinks?|basins?)\M','industrial-kitchen',10),
('wash-up-cleaning','\m(cleaning|bins?|mops?)\M','industrial-kitchen',10),
('storage-tables','\m(worktables?|work\s+tables?|prep\s+(tables?|counters?)|stainless\s+steel\s+tables?)\M','industrial-kitchen',0),
('storage-shelving','\m(shelving|shelves|cupboards?)\M','industrial-kitchen',10),
('storage-trolleys','\m(trolleys?|racks?)\M','industrial-kitchen',10),
('kitchenware-cookware','\m(cookware|baking\s+trays?|pots?|saucepans?)\M','industrial-kitchen',10),
('kitchenware-utensils','\m(utensils?)\M','industrial-kitchen',10),
('kitchenware-crockery','\m(crockery|cutlery|glassware)\M','industrial-kitchen',10),
('kitchenware-containers','\m(food\s+containers?|gastronorm|pans?)\M','industrial-kitchen',10),
('kitchenware-extraction','\m(extraction|extractors?|ventilation)\M','industrial-kitchen',10),
('kitchenware-parts','\m(spare\s+parts?|accessories)\M','industrial-kitchen',10),
('seating-sofas','\m(sofas?|couches|couch)\M','homestaging',10),
('seating-armchairs','\m(armchairs?|recliners?)\M','homestaging',10),
('seating-dining-chairs','\mchairs?\M','homestaging',10),
('seating-stools','\mstools?\M','homestaging',10),
('seating-benches','\m(benches|bench|ottomans?)\M','homestaging',10),
('tables-dining','\m(dining\s+(tables?|sets?)|dining\s+room\s+tables?|table\s+and\s+chair\s+sets?)\M','homestaging',10),
('tables-coffee','\mcoffee\s+tables?\M','homestaging',10),
('tables-side-console','\m(side|console|end)\s+tables?\M','homestaging',10),
('tables-desks','\m(desks?|workstations?)\M','homestaging',10),
('tables-folding','\m(folding|foldable)\s+tables?\M','homestaging',10),
('wardrobes-freestanding','\mwardrobes?\M','homestaging',10),
('wardrobes-drawers','\m(chests?|chest\s+of\s+drawers?|drawers?)\M','homestaging',10),
('wardrobes-shelving','\m(cabinets?|sideboards?)\M','homestaging',10),
('home-bookcases','\m(bookcases?|bookshelves|shelving|shelves)\M','homestaging',10),
('home-tv-units','\m(tv|television)\s+(units?|stands?|cabinets?)\M','homestaging',0),
('home-office-storage','\m(filing\s+cabinets?|office\s+storage)\M','homestaging',0),
('beds-frames','\m(beds?|bed\s+bases?|bed\s+frames?)\M','homestaging',10),
('beds-mattresses','\mmattress(es)?\M','homestaging',10),
('beds-camping','\m(foam|camping)\s+mattress(es)?\M','homestaging',0),
('beds-headboards','\mheadboards?\M','homestaging',10),
('beds-bedsides','\m(bedside|dressing)\s+tables?\M','homestaging',10),
('decor-mirrors-art','\m(mirrors?|wall\s+art|paintings?)\M','homestaging',10),
('decor-lighting','\m(lamps?|lighting|pendants?|chandeliers?)\M','homestaging',10),
('decor-soft-furnishing','\m(rugs?|curtains?|cushions?)\M','homestaging',10),
('decor-items','\m(vases?|ornaments?|decorative)\M','homestaging',10),
('decor-household','\m(household|homeware|kitchenware)\M','homestaging',10),
('appliances-kitchen','\m(microwaves?|toasters?|kettles?|domestic\s+(fridges?|ovens?))\M','homestaging',10),
('appliances-laundry','\m(washing\s+machines?|tumble\s+dryers?|laundry)\M','homestaging',10),
('appliances-small','\m(vacuum\s+cleaners?|irons?|fans?)\M','homestaging',10),
('electronics-tv-audio','\m(tvs?|televisions?|speakers?|stereos?|amplifiers?)\M','homestaging',10),
('electronics-computers','\m(computers?|desktops?|laptops?|keyboards?|monitors?|printers?|mice)\M','homestaging',0),
('outdoor-furniture','\m(patio|garden\s+furniture|outdoor\s+(tables?|chairs?|furniture))\M','homestaging',0),
('outdoor-braais','\m(braais?|barbecues?|bbqs?)\M','homestaging',10),
('outdoor-umbrellas','\m(umbrellas?|parasols?)\M','homestaging',10),
('outdoor-garden-items','\m(planters?|garden\s+(tools?|items?)|lawnmowers?)\M','homestaging',10),
('fitness-cardio','\m(treadmills?|spin\s+bikes?|exercise\s+(bikes?|steppers?)|steppers?|ellipticals?|rowing\s+machines?)\M','homestaging',0),
('fitness-weights','\m(weights?|dumbbells?|barbells?|weight\s+benches?)\M','homestaging',10),
('fitness-strength','\m(strength|multi[ -]?gyms?|leg\s+press|cable\s+machines?)\M','homestaging',10),
('fitness-accessories','\m(yoga|fitness\s+accessories|exercise\s+mats?|resistance\s+bands?)\M','homestaging',10);
with matched as (
 select distinct on(i.id) i.id,s.id as subcategory_id,s.category_id
 from public.items i left join public.categories c on c.id=i.category_id left join public.divisions d on d.id=c.division_id
 cross join item_type_rules r join public.subcategories s on s.slug=r.slug
 where i.deleted_at is null and lower(extensions.unaccent(i.title)) ~ r.pattern
   and not (r.slug='seating-dining-chairs' and lower(i.title) ~ '\mtables?\M')
   and (d.slug=r.division or i.category_id is null)
 order by i.id,r.priority,length(r.pattern) desc,r.slug
)
update public.items i set category_id=m.category_id,subcategory_id=m.subcategory_id from matched m
where i.id=m.id and row(i.category_id,i.subcategory_id) is distinct from row(m.category_id,m.subcategory_id);
-- Repair a legacy request only when its own words name one unambiguous type.
with matched as (
 select w.id,min(s.id::text)::uuid subcategory_id,min(s.category_id::text)::uuid category_id
 from public.lead_interests w left join public.categories c on c.id=w.category_id left join public.divisions d on d.id=c.division_id
 cross join item_type_rules r join public.subcategories s on s.slug=r.slug
 where w.active and lower(extensions.unaccent(w.description)) ~ r.pattern
   and (d.slug=r.division or w.category_id is null)
 group by w.id having count(*)=1
)
update public.lead_interests w set category_id=m.category_id,subcategory_id=m.subcategory_id from matched m
where w.id=m.id and row(w.category_id,w.subcategory_id) is distinct from row(m.category_id,m.subcategory_id);
update public.categories set active=false where slug in ('bakery','lighting');
update public.subcategories s set active=false where exists(select 1 from legacy_type_map m where m.old_slug=s.slug);

alter table public.tags add column category_ids uuid[] not null default '{}';
-- Existing catering tags keep their identities and current item links.
update public.tags set category_ids=(select array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='industrial-kitchen' and c.active);
insert into public.tags(slug,name,category_ids) select app.slugify('Single-phase'),'Single-phase',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='industrial-kitchen' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Floor-standing'),'Floor-standing',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='industrial-kitchen' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Freestanding'),'Freestanding',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='industrial-kitchen' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Stainless steel'),'Stainless steel',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='industrial-kitchen' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Wood'),'Wood',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Metal'),'Metal',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Glass'),'Glass',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Plastic'),'Plastic',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Fabric'),'Fabric',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Leather'),'Leather',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Faux leather'),'Faux leather',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Indoor'),'Indoor',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Outdoor'),'Outdoor',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Foldable'),'Foldable',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Stackable'),'Stackable',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('Adjustable'),'Adjustable',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
insert into public.tags(slug,name,category_ids) select app.slugify('On wheels'),'On wheels',array_agg(c.id) from public.categories c join public.divisions d on d.id=c.division_id where d.slug='homestaging' and c.active on conflict(slug) do nothing;
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('cooking','coffee-beverage','warming-serving')) where slug='gas';
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('cooking','refrigeration','preparation','warming-serving','coffee-beverage','wash-up')) where slug='single-phase';
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('cooking','refrigeration','preparation','warming-serving','coffee-beverage','wash-up')) where slug='three-phase';
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('cooking','refrigeration','preparation','warming-serving','coffee-beverage','wash-up')) where slug='electric';
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('wash-up')) where slug='pass-through';
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('refrigeration','warming-serving')) where slug='glass-door';
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('refrigeration','preparation','wash-up')) where slug='under-counter';
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('seating','beds-bedroom','decor-textiles','outdoor-garden')) where slug='fabric';
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('seating','beds-bedroom')) where slug='leather';
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('seating','beds-bedroom')) where slug='faux-leather';
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('seating','tables-desks','wardrobes-storage','beds-bedroom','decor-textiles','outdoor-garden')) where slug='wood';
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('seating','tables-desks','wardrobes-storage','outdoor-garden')) where slug='stackable';
update public.tags set category_ids=(select array_agg(id) from public.categories where slug in ('seating','tables-desks','beds-bedroom','outdoor-garden','gym-fitness')) where slug='foldable';

create or replace function public.add_catalogue_tag(p_name text,p_category_id uuid)
returns public.tags language plpgsql security definer set search_path='' as $$
declare result public.tags; label text:=btrim(p_name); key text:=app.slugify(label);
begin
 if not app.is_staff() then raise exception 'Not permitted' using errcode='insufficient_privilege'; end if;
 if label is null or length(label) not between 2 and 50 or key='' then raise exception 'Use a tag name between 2 and 50 characters.'; end if;
 if not exists(select 1 from public.categories where id=p_category_id and active) then raise exception 'Choose a category first.'; end if;
 insert into public.tags(slug,name,category_ids) values(key,label,array[p_category_id])
 on conflict(slug) do update set active=true,category_ids=(select array_agg(distinct x) from unnest(public.tags.category_ids || excluded.category_ids) x)
 returning * into result;
 return result;
end $$;
revoke all on function public.add_catalogue_tag(text,uuid) from public,anon;
grant execute on function public.add_catalogue_tag(text,uuid) to authenticated;
notify pgrst,'reload schema';
