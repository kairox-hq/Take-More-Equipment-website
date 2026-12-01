import Link from "next/link";
import { notFound } from "next/navigation";
import { Field, Input, Panel, Select, Textarea } from "@takemore/ui";
import { randsExact as rands, todaySA } from "@takemore/core";
import { requireStaff } from "@/lib/supabase";
import { consignmentBalance, expenseTreatment, getConsignmentReport } from "@/lib/consignment";
import ConsignmentStatement from "@/components/ConsignmentStatement";
import { receiveBatch, recordExpense, recordPayout, returnSupplierUnit, saveSupplier } from "../actions";
import ConsignmentForm from "../ConsignmentForm";
import SupplierFields from "../SupplierFields";

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const { id } = await params;
  const report = await getConsignmentReport(id);
  if (!report) notFound();
  const { supplier, batches, units } = report;
  const { due } = consignmentBalance(report);
  const today = todaySA();

  return <div className="max-w-5xl space-y-4">
    <header className="flex flex-wrap justify-between items-end gap-3">
      <div><Link href="/consignment" className="text-xs text-muted hover:text-white">← Consignment</Link>
        <h1 className="text-xl font-medium mt-2">{supplier.name}</h1></div>
      <div className="flex flex-wrap gap-2">
        <a className="rounded-xl border border-border px-4 py-2 text-sm hover:border-white/25" href={`/consignment/${id}/print`} target="_blank" rel="noopener">Print statement</a>
        <a className="rounded-xl border border-border px-4 py-2 text-sm hover:border-white/25" href={`/api/consignment/${id}/statement`}>Download statement</a>
      </div>
    </header>
    <Panel><ConsignmentStatement report={report} /></Panel>
    {due > 0 && <Panel title="Record a payout" subtitle="Record a payment that has already been made.">
      <ConsignmentForm action={recordPayout.bind(null,id)} label="Record payout" confirm="Record this supplier payout?">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`Amount (R), up to ${rands(due)}`} required><Input name="amount" type="number" min={0.01} step={0.01} max={(due/100).toFixed(2)} required /></Field>
          <Field label="Paid on" required><Input type="date" name="date" defaultValue={today} max={today} required /></Field>
          <Field label="Method" required><Select name="method"><option value="eft">EFT</option><option value="cash">Cash</option><option value="other">Other</option></Select></Field>
          <Field label="Reference" required><Input name="reference" required maxLength={200} /></Field>
        </div>
      </ConsignmentForm>
    </Panel>}
    <Panel title="Receive a batch">
      <ConsignmentForm action={receiveBatch.bind(null,id)} label="Create batch">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Received on" required><Input type="date" name="received_on" defaultValue={today} max={today} required /></Field>
          <Field label="Supplier share (%)" hint="Take More receives the remainder." required><Input type="number" step={0.01} min={0} max={100} name="supplier_percent" required /></Field>
        </div>
        <Field label="Expense agreement" required><Select name="expense_treatment" defaultValue="" required>
          <option value="" disabled>Choose the agreed treatment</option>
          <option value="deduct_before_split">Deduct before splitting and reimburse the payer</option>
          <option value="payer_absorbs">Payer absorbs expenses</option>
        </Select></Field>
        <p className="text-xs text-muted">Assign units to the batch from the product's Physical units panel.</p>
      </ConsignmentForm>
    </Panel>
    {batches.map(batch => {
      const batchUnits = units.filter(unit => unit.batch_id === batch.id);
      const canReturn = batchUnits.filter(unit => unit.stock_state === "Available" ||
        (unit.stock_state === "Withdrawn" && !unit.order_id));
      return <Panel key={batch.id} title={batch.code} subtitle={`Received ${batch.received_on} · Supplier ${batch.supplier_bps / 100}% · Take More ${batch.take_more_bps / 100}%`}>
        <p className="text-xs text-muted mb-3">{expenseTreatment(batch.expense_treatment)}</p>
        {batchUnits.length === 0 ? <p className="text-sm">No units assigned yet.</p> : <>
          <details className="space-y-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">Record expense</summary>
            <ConsignmentForm action={recordExpense.bind(null,id,batch.id)} label="Record expense">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Expense type"><Select name="kind"><option value="repairs">Repairs</option><option value="transport">Transport</option><option value="cleaning">Cleaning</option><option value="other">Other</option></Select></Field>
                <Field label="Paid by"><Select name="paid_by"><option value="take_more">Take More</option><option value="supplier">Supplier</option></Select></Field>
                <Field label="Amount (R)" required><Input type="number" name="amount" min={0.01} step={0.01} required /></Field>
                <Field label="Expense date" required><Input type="date" name="date" defaultValue={today} max={today} required /></Field>
              </div>
              <Field label="Description"><Textarea name="memo" maxLength={1000} rows={2} /></Field>
              <fieldset>
                <legend className="text-xs text-muted">Allocate equally across selected units</legend>
                <div className="flex flex-wrap gap-3 mt-2">
                  {batchUnits.map(unit => <label key={unit.unit_id} className="flex items-center gap-1.5 text-sm">
                    <input type="checkbox" name="unit_id" value={unit.unit_id} className="accent-accent" />{unit.unit_code}
                  </label>)}
                </div>
              </fieldset>
            </ConsignmentForm>
          </details>
          {canReturn.length > 0 && <details className="py-2 space-y-3">
            <summary className="cursor-pointer text-sm font-medium">Return a unit to the supplier</summary>
            {canReturn.map(unit => <div key={unit.unit_id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2">
              <Link href={`/items/${unit.item_id}`} className="text-sm hover:text-accent">{unit.unit_code} · {unit.title}</Link>
              <ConsignmentForm action={returnSupplierUnit.bind(null,id,unit.unit_id)} label={`Return ${unit.unit_code}`}
                confirm={`Record the return of ${unit.unit_code} to the supplier? This removes it from available stock.`} />
            </div>)}
          </details>}
        </>}
      </Panel>;
    })}
    <Panel title="Supplier profile">
      <ConsignmentForm action={saveSupplier.bind(null,id)} label="Save profile" reset={false}>
        <SupplierFields supplier={supplier} />
      </ConsignmentForm>
    </Panel>
  </div>;
}
