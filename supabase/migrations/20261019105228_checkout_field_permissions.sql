-- Orders intentionally use column grants to keep sale terms behind their RPCs.
-- Adding fields does not extend those grants automatically. The existing staff
-- RLS policies continue to restrict these writes to draft orders.
grant insert(delivery_fee_mode,sales_channel,sales_channel_reference),
      update(delivery_fee_mode,sales_channel,sales_channel_reference)
on public.orders to authenticated;
notify pgrst,'reload schema';
