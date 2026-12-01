import { notFound } from "next/navigation";
import PrintableDocument from "@/components/PrintableDocument";
import { getQuoteDocument } from "@/lib/quotes";
import { requireStaff } from "@/lib/supabase";

export default async function QuotePrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const { id } = await params;
  const doc = await getQuoteDocument(id);
  if (!doc) notFound();
  return <PrintableDocument doc={doc} download={`/api/quotes/${id}?download=1`} />;
}
