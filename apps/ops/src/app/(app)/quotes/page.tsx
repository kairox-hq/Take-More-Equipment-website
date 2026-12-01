import Link from "next/link";
import { Panel } from "@takemore/ui";
import { requireStaff, supabase } from "@/lib/supabase";
import { openQuote } from "./actions";

export default async function QuotesPage() {
  await requireStaff();
  const client = await supabase();
  const { data, error } = await client.from("quotes")
    .select("id,code,created_at,issued_at,converted_order_id,lead:leads(full_name,business_name)")
    .order("created_at", { ascending: false });
  if (error) throw new Error("Could not load quotes.");

  return <div className="max-w-4xl space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <Link href="/orders" className="text-xs text-muted hover:text-white">← Orders</Link>
        <h1 className="text-xl font-medium mt-2">Quotes</h1>
      </div>
      <form action={openQuote}>
        <button className="rounded-xl px-4 py-2.5 text-sm font-medium bg-accent text-background">New quote</button>
      </form>
    </header>
    <Panel>
      {data.length === 0 ? <p className="text-sm text-muted">No quotes yet.</p> : <ul className="divide-y divide-border">
        {data.map(quote => <li key={quote.id}>
          <Link href={`/quotes/${quote.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:text-accent">
            <span className="text-sm">{quote.code} · {quote.lead?.business_name || quote.lead?.full_name || "No customer"}</span>
            <span className="text-xs text-muted">{quote.converted_order_id ? "Converted" : quote.issued_at ? "Issued" : "Draft"}</span>
          </Link>
        </li>)}
      </ul>}
    </Panel>
  </div>;
}
