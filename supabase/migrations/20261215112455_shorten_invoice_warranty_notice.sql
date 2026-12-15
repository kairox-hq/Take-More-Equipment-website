-- Each invoice keeps the footer saved when it was issued.
alter table public.order_invoices alter column warranty_notice set default
  'No additional warranty or guarantee unless agreed otherwise.';
