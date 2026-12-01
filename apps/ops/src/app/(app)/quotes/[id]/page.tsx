import { notFound } from "next/navigation";
import { requireStaff, supabase } from "@/lib/supabase";
import { QUOTE_CUSTOMER_FIELDS } from "@/lib/quotes";
import QuoteScreen from "./QuoteScreen";

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const { id } = await params;
  const client = await supabase();
  const [quote, lines] = await Promise.all([
    client.from("quotes").select(`id,code,issued_at,converted_order_id,lead:leads(${QUOTE_CUSTOMER_FIELDS})`).eq("id", id).maybeSingle(),
    client.from("quote_lines").select("id,unit_code,description,price_cents").eq("quote_id",id).order("position"),
  ]);
  if (quote.error || lines.error) throw new Error("Could not load this quote.");
  if (!quote.data) notFound();
  return <QuoteScreen quote={quote.data} lines={lines.data} />;
}
