import { NextResponse } from "next/server";
import { todaySA } from "@takemore/core";
import { consignmentBalance, expensePayer, expenseTreatment, getConsignmentReport } from "@/lib/consignment";
import { currentStaff } from "@/lib/supabase";

export const dynamic = "force-dynamic";

function cell(value: string | number | null): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? `'${value}` : value;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!await currentStaff()) return new NextResponse("Not signed in.", { status: 401 });
  const { id } = await params;
  const report = await getConsignmentReport(id);
  if (!report) return new NextResponse("Supplier not found.", { status: 404 });
  const { earned, paid, due } = consignmentBalance(report);

  const rows: (string | number | null)[][] = [
    ["Take More consignment statement",report.supplier.name,todaySA()],
    ["Supplier earned (R)",earned / 100],["Supplier paid (R)",paid / 100],["Outstanding (R)",due / 100],[],
    ["Batch","Received","Supplier %","Take More %","Expense treatment"],
    ...report.batches.map(batch => [batch.code,batch.received_on,batch.supplier_bps/100,batch.take_more_bps/100,expenseTreatment(batch.expense_treatment)]),
    [],["Unit","Description","Batch","Status","Order","Selling price (R)","Expenses (R)","Supplier share (R)","Take More share (R)","Reimbursed to supplier (R)","Supplier earned (R)"],
    ...report.units.map(unit => [unit.unit_code,unit.title,unit.batch_code,unit.stock_state,unit.order_code,
      unit.selling_price_cents === null ? null : unit.selling_price_cents/100,unit.expenses_cents/100,
      unit.supplier_share_cents/100,unit.take_more_share_cents/100,unit.supplier_reimbursed_cents/100,unit.supplier_earned_cents/100]),
    [],["Expense date","Batch","Type","Payer","Amount (R)","Units"],
    ...report.expenses.map(expense => [expense.incurred_on,expense.batch_code,expense.kind,expensePayer(expense.paid_by),expense.amount_cents/100,expense.units.join(", ")]),
    [],["Payout date","Amount (R)","Method","Reference"],
    ...report.payouts.map(payout => [payout.paid_on,payout.amount_cents/100,payout.method,payout.reference]),
    [],["Sales cancelled","Order","Selling price reversed (R)","Cancelled on"],
    ...report.cancellations.map(sale => [sale.unit_code,sale.order_code,sale.selling_price_cents/100,sale.voided_at]),
  ];
  return new NextResponse("\uFEFF" + rows.map(row => row.map(cell).join(",")).join("\r\n"), { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="consignment-statement-${todaySA()}.csv"`,
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
  } });
}
