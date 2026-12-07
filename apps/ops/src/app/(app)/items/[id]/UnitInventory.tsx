import Link from "next/link";
import { STATUS_LABELS } from "@takemore/core";
import { Field, Panel, Select } from "@takemore/ui";
import type { ItemUnit } from "@/lib/queries";
import { assignBatch } from "../../consignment/actions";
import ConsignmentForm from "../../consignment/ConsignmentForm";

export default function UnitInventory({ itemId, units, batchChoices }: {
  itemId: string; units: ItemUnit[]; batchChoices: { id: string; label: string }[];
}) {
  const available = units.filter(u => !u.retired_at && !u.line && !["sold", "handed_over", "reserved"].includes(u.status));
  const assignable = available.filter(unit => !unit.batch);
  return <Panel title="Physical units" subtitle={`${available.length} available · Each number stays with the same physical item.`}>
    <div className="flex justify-end mb-3"><a href={`/items/${itemId}/label`} target="_blank" rel="noreferrer" className="text-xs text-accent">Print unit labels</a></div>
    {units.length === 0 ? <p className="text-sm text-muted">No units recorded. Increase the total quantity to add stock.</p> :
      <ul className="divide-y divide-border">{units.map(unit => {
        const order = unit.line?.order;
        const status = unit.consignment_returned_at ? "Returned to supplier" : unit.retired_at ? "Removed from stock" : unit.status === "sold" || unit.status === "handed_over" ? "Sold"
          : order && unit.status !== "reserved" ? `${STATUS_LABELS[unit.status]} · held`
          : order ? order.kind === "hire" && order.status === "paid" ? "On hire" : order.purchase_option === "layby" ? "On lay-by" : order.purchase_option === "asset_finance" ? "Rental Finance" : "Held"
          : unit.status === "listed" ? "Available" : STATUS_LABELS[unit.status];
        return <li key={unit.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm">
          <span className="font-mono">{unit.code}</span><span className="text-muted">{status}</span>
          {unit.batch?.supplier ? <Link href={`/consignment/${unit.batch.supplier.id}`} className="text-xs text-accent">
            Consignment · {unit.batch.code} · {unit.batch.supplier.name}
          </Link> : <span className="text-xs text-muted">Take More stock</span>}
          {order && <Link href={`/orders/${order.id}`} className="text-accent">{order.code}</Link>}
          {!unit.retired_at && <a href={`/items/${itemId}/label?format=sticker&unit=${unit.id}`} target="_blank" rel="noreferrer" aria-label={`Print price sticker ${unit.code}`} className="ml-auto text-xs text-muted hover:text-accent">Sticker</a>}
        </li>;
      })}</ul>}
    {assignable.length > 0 && <details className="mt-3 pt-3 border-t border-border space-y-3">
      <summary className="text-sm font-medium cursor-pointer">Assign units to a consignment batch</summary>
      {batchChoices.length === 0 ? <Link href="/consignment" className="inline-block text-accent text-sm">Create a supplier and batch</Link>
        : <ConsignmentForm action={assignBatch.bind(null,itemId)} label="Assign units">
          <Field label="Supplier batch" required><Select name="batch_id" defaultValue="" required>
            <option value="" disabled>Choose batch</option>
            {batchChoices.map(batch => <option key={batch.id} value={batch.id}>{batch.label}</option>)}
          </Select></Field>
          <fieldset><legend className="text-xs text-muted">Units to assign</legend>
            <div className="flex flex-wrap gap-3 mt-2">{assignable.map(unit => <label key={unit.id} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" name="unit_id" value={unit.id} className="accent-accent" />{unit.code}
            </label>)}</div>
          </fieldset>
        </ConsignmentForm>}
    </details>}
  </Panel>;
}
