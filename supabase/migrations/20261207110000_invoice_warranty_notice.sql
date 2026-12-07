-- Keep the notice with the issued row. Set the default after adding the column
-- so reprinting an existing invoice keeps the wording it was issued with.
alter table public.order_invoices add column warranty_notice text;
alter table public.order_invoices alter column warranty_notice set default
  'No additional warranty or guarantee unless agreed otherwise. Your statutory rights remain unaffected.';
