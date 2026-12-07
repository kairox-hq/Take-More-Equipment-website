import { notFound } from "next/navigation";
import Link from "next/link";
import { canSeeCosts } from "@takemore/core";
import { requireStaff } from "@/lib/supabase";
import { getOrder, getOrderEconomics, getOrderInvoices, getOrderLines } from "@/lib/orders";
import { invoicingIsConfigured } from "@/lib/invoice";
import OrderScreen from "./OrderScreen";

export const dynamic = "force-dynamic";

export default async function OrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // One round for everything — each query needs only the id from the URL, so
  // waiting for the order before asking for its lines and invoices was a full
  // extra round trip.
  //
  // The cost fetch is skipped entirely rather than fetched and hidden, the way
  // items/[id]/page.tsx does it. Today can_see_costs() is every approved
  // account, so this is always true — but keeping the shape is what makes
  // re-restricting one line in Postgres rather than an audit of every screen.
  // The gate chains off the (per-request cached) auth check so it still never
  // fires for a role that may not see costs.
  const staffPromise = requireStaff();
  const [staff, order, lines, economics, invoices] = await Promise.all([
    staffPromise,
    getOrder(id),
    getOrderLines(id),
    staffPromise.then((s) =>
      canSeeCosts(s.role) ? getOrderEconomics(id) : { order: null, lines: [] }
    ),
    getOrderInvoices(id),
  ]);
  if (!order) notFound();
  const lead = order.lead;
  const invoiceSummaries = invoices.map(({ customer_snapshot: customer, ...invoice }) => ({
    ...invoice,
    customer_changed: Boolean(lead && customer && [
      [lead.full_name, customer.name], [lead.business_name, customer.business],
      [lead.phone, customer.phone], [lead.email, customer.email],
      [lead.billing_address, customer.address], [lead.vat_number, customer.vat_number],
      [lead.business_registration_number, customer.business_registration_number],
    ].some(([current, issued]) => (current ?? null) !== (issued ?? null))),
  }));

  return (
    <div className="max-w-5xl">
      <Link
        href="/orders"
        className="inline-flex items-center gap-1.5 text-xs font-light text-muted hover:text-white transition-colors mb-4"
      >
        <iconify-icon icon="solar:arrow-left-linear" width="14" height="14" noobserver="" />
        Orders
      </Link>

      <OrderScreen
        order={order}
        lines={lines}
        economics={economics.order}
        lineCosts={economics.lines}
        invoices={invoiceSummaries}
        // Read on the server because the business's own details are environment
        // variables — this repository is public, so they cannot be in source and
        // the browser has no way to see them. The panel only needs to know
        // whether a document could be issued, and why not when it could not.
        invoicing={invoicingIsConfigured()}
        role={staff.role}
        financeInitialPercent={Number(process.env.ASSET_FINANCE_INITIAL_PERCENT) || undefined}
      />
    </div>
  );
}
