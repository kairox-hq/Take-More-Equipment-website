import { notFound } from "next/navigation";
import PrintableDocument from "@/components/PrintableDocument";
import { getInvoiceDocument } from "@/lib/orders";
import { requireStaff } from "@/lib/supabase";

export default async function InvoicePrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const { id } = await params;
  const doc = await getInvoiceDocument(id);
  if (!doc) notFound();
  return <PrintableDocument doc={doc} download={`/api/invoices/${id}?download=1`} />;
}
