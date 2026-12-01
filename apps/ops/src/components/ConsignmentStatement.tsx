import { randsExact as rands } from "@takemore/core";
import { consignmentBalance, expensePayer, type ConsignmentReport } from "@/lib/consignment";

export default function ConsignmentStatement({ report }: { report: ConsignmentReport }) {
  const { earned, paid, due } = consignmentBalance(report);
  const { units, expenses, payouts, cancellations } = report;
  const available = units.filter(unit => unit.stock_state === "Available").length;
  const sold = units.filter(unit => unit.stock_state === "Sold").length;
  const awaiting = units.filter(unit => unit.stock_state === "Awaiting payment").length;
  const returned = units.filter(unit => unit.stock_state === "Returned").length;
  const batchById = new Map(report.batches.map(batch => [batch.id,batch]));

  return <div className="space-y-5 text-sm">
    <dl className="grid grid-cols-2 md:grid-cols-4 print:grid-cols-4 gap-3 border-b border-current/10 pb-3">
      <div><dt>Received</dt><dd className="font-semibold">{units.length}</dd></div>
      <div><dt>Available</dt><dd className="font-semibold">{available}</dd></div>
      <div><dt>Sold and paid</dt><dd className="font-semibold">{sold}</dd></div>
      <div><dt>Returned</dt><dd className="font-semibold">{returned}</dd></div>
    </dl>
    <dl className="grid grid-cols-2 md:grid-cols-4 print:grid-cols-4 gap-3">
      <div><dt>Earned incl. reimbursement</dt><dd className="font-semibold">{rands(earned)}</dd></div>
      <div><dt>Paid to supplier</dt><dd className="font-semibold">{rands(paid)}</dd></div>
      <div><dt>{due < 0 ? "Overpaid" : "Outstanding to supplier"}</dt><dd className="font-semibold">{rands(Math.abs(due))}</dd></div>
      <div><dt>Awaiting customer payment</dt><dd className="font-semibold">{awaiting} unit(s)</dd></div>
    </dl>
    {units.length > 0 && <section>
      <h2 className="font-semibold mb-2">Stock and sales</h2>
      <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full text-left border-collapse text-xs">
          <thead><tr className="border-b border-current/20">
            <th className="py-2 pr-2">Unit / batch</th><th className="pr-2">Status</th><th className="pr-2">Sale price</th>
            <th className="pr-2">Expenses</th><th className="pr-2">Agreed split</th><th>Earned</th>
          </tr></thead>
          <tbody>{units.map(unit => {
            const batch = batchById.get(unit.batch_id);
            return <tr key={unit.unit_id} className="border-b border-current/10 align-top">
              <td className="py-2 pr-2"><strong>{unit.unit_code}</strong> · {unit.title}<br />{unit.batch_code}</td>
              <td className="pr-2 py-2">{unit.stock_state}{unit.order_code && <><br />{unit.order_code}</>}</td>
              <td className="pr-2 py-2 whitespace-nowrap">{unit.selling_price_cents === null ? "—" : rands(unit.selling_price_cents)}</td>
              <td className="pr-2 py-2 whitespace-nowrap">{rands(unit.expenses_cents)}</td>
              <td className="pr-2 py-2">{batch && <>Supplier {batch.supplier_bps/100}%<br />Take More {batch.take_more_bps/100}%</>}
                {unit.stock_state === "Sold" && <><br />{rands(unit.supplier_share_cents)} / {rands(unit.take_more_share_cents)}</>}
              </td>
              <td className="py-2">{rands(unit.supplier_earned_cents)}
                {unit.supplier_reimbursed_cents > 0 && <><br />Incl. {rands(unit.supplier_reimbursed_cents)} reimbursed</>}
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </section>}
    {expenses.length > 0 && <section>
      <h2 className="font-semibold mb-2">Expenses</h2>
      <ul className="space-y-2">
        {expenses.map(expense => <li key={expense.id} className="break-inside-avoid">
          <div>{expense.incurred_on} · {expense.batch_code} · <span className="capitalize">{expense.kind}</span> · {rands(expense.amount_cents)} · Paid by {expensePayer(expense.paid_by)}</div>
          <p className="text-xs">Units {expense.units.join(", ")}{expense.memo ? ` · ${expense.memo}` : ""}</p>
        </li>)}
      </ul>
    </section>}
    {payouts.length > 0 && <section>
      <h2 className="font-semibold mb-2">Payouts recorded</h2>
      <ul className="space-y-1">{payouts.map(payout => <li key={payout.id}>{payout.paid_on} · {rands(payout.amount_cents)} · {payout.method === "eft" ? "EFT" : payout.method} · {payout.reference}</li>)}</ul>
    </section>}
    {cancellations.length > 0 && <section>
      <h2 className="font-semibold mb-2">Cancelled sales</h2>
      <ul className="space-y-1">{cancellations.map(sale => <li key={sale.id}>
        {sale.unit_code} · {sale.order_code} · {rands(sale.selling_price_cents)} reversed
      </li>)}</ul>
    </section>}
  </div>;
}
