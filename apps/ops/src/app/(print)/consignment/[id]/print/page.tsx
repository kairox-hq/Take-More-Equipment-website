import { notFound } from "next/navigation";
import { todaySA } from "@takemore/core";
import { requireStaff } from "@/lib/supabase";
import { getConsignmentReport } from "@/lib/consignment";
import ConsignmentStatement from "@/components/ConsignmentStatement";
import PrintDocumentButton from "@/components/PrintDocumentButton";

export default async function StatementPrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const { id } = await params;
  const report = await getConsignmentReport(id);
  if (!report) notFound();

  return <main className="mx-auto max-w-4xl p-6 print:p-0">
    <style>{`@page { size: A4; margin: 14mm; } @media print { thead { display: table-header-group; } tr { break-inside: avoid; } }`}</style>
    <div className="print:hidden mb-4"><PrintDocumentButton auto /></div>
    <header className="border-b border-black pb-3 mb-5">
      <h1 className="text-xl font-semibold">Take More · Consignment statement</h1>
      <p>{report.supplier.name} · {todaySA()}</p>
    </header>
    <ConsignmentStatement report={report} />
  </main>;
}
