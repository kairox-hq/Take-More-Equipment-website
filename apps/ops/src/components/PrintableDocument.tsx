import QRCode from "qrcode";
import { INVOICE_HEADINGS, PAYMENT_METHOD_LABELS, QUOTE_STOCK_TERMS, REFUND_METHOD_LABELS,
  checkInvoiceTotals, formatPhone, invoiceAddressee, randsExact as rands, type InvoiceDocument } from "@takemore/core";
import { TAKE_MORE_REVIEW_URL } from "@/lib/review-qr";
import PrintDocumentButton from "./PrintDocumentButton";

const printedDate = (value: string | null, timeZone = "Africa/Johannesburg") =>
  value ? new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeZone }).format(new Date(value)) : "—";

function Details({ title, rows }: { title: string; rows: [string, string | null | undefined][] }) {
  return <div className="break-inside-avoid min-w-0 space-y-1">
    <h2 className="font-semibold">{title}</h2>
    <dl>{rows.filter(([, value]) => value).map(([label,value]) => <div key={label} className="grid grid-cols-[7rem_1fr] gap-2 break-words">
      <dt className="text-slate-600">{label}</dt><dd className="whitespace-pre-wrap">{value}</dd>
    </div>)}</dl>
  </div>;
}

export default async function PrintableDocument({ doc, download }: { doc: InvoiceDocument; download: string }) {
  const fault = checkInvoiceTotals(doc);
  if (fault) return <p className="p-6 text-sm">{fault}</p>;

  const { customer, issuer } = doc;
  const quote = doc.kind === "quote";
  const reviewUrl = doc.kind === "invoice" ? TAKE_MORE_REVIEW_URL : null;
  const qr = reviewUrl ? await QRCode.toDataURL(reviewUrl, { width: 320, margin: 4, errorCorrectionLevel: "M" }) : null;
  const received = doc.received_cents ?? (doc.kind === "invoice" ? doc.total_cents : 0);
  const balance = doc.balance_cents ?? Math.max(0, doc.total_cents - received);
  const refund = doc.refund_due_cents ?? Math.max(0, received - doc.total_cents);
  const totals: [string, string | null][] = [
    ["Subtotal", rands(doc.subtotal_cents)],
    ["Delivery", doc.delivery ? rands(doc.delivery.fee_cents) : null],
    ["Installation", doc.charges?.installation_cents ? rands(doc.charges.installation_cents) : null],
    [doc.adjustment_cents < 0 ? "Discount" : "Adjustment", doc.adjustment_cents ? rands(doc.adjustment_cents) : null],
    [quote ? "Quoted total" : "Order total", rands(doc.total_cents)],
    ["Initial payment received", !quote && doc.deposit_cents ? rands(Math.min(doc.deposit_cents, received)) : null],
    ["Payments received, less refunds", quote ? null : rands(received)],
    ["Outstanding balance", quote ? null : rands(balance)],
    ["Refund due", refund ? rands(refund) : null],
  ];

  return <main className="mx-auto max-w-3xl p-6 print:p-0 text-sm print:text-[10pt]">
    <style>{`@page { size: A4; margin: 14mm; } @media print { thead { display: table-header-group; } tr, footer { break-inside: avoid; } }`}</style>
    <nav aria-label="Document actions" className="print:hidden flex items-center gap-4 mb-6">
      <PrintDocumentButton auto />
      <a href={download} className="underline underline-offset-2">Save as PDF</a>
    </nav>
    <header className="flex flex-wrap items-start justify-between gap-3 border-b border-black pb-4">
      <div><p className="font-semibold">{issuer.legal_name}</p><h1 className="font-bold text-2xl">{INVOICE_HEADINGS[doc.kind]} {doc.number}</h1></div>
      <p className="text-right">Date {printedDate(doc.issued_at)}
        {!quote && <><br />Order {doc.order_code}<br />{balance === 0 ? "Paid" : "Due"} {printedDate(doc.due_at)}</>}
      </p>
    </header>
    {quote && <p className="mt-4 font-medium">{QUOTE_STOCK_TERMS}</p>}
    <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4 mt-5 mb-6">
      <Details title="From" rows={[[ "Address", issuer.address],["Registration",issuer.registration_number],
        ["Phone",issuer.phone && formatPhone(issuer.phone)],["Email",issuer.email]]} />
      <Details title={quote ? "Prepared for" : "Bill to"} rows={[
        ["Name",invoiceAddressee(customer)],["Contact",customer.business ? customer.name : null],
        ["Phone",customer.phone && formatPhone(customer.phone)],["Email",customer.email],
        ["Billing address",customer.address],["VAT number",customer.vat_number],
        ["Company reg.",customer.business_registration_number],
      ]} />
    </div>
    <table className="w-full text-left border-collapse">
      <thead><tr className="border-b border-black">
        <th className="py-2 pr-2">Item no.</th><th>Description</th><th className="text-right">Qty</th>
        <th className="text-right pl-2">Unit price</th><th className="text-right pl-2">Total</th>
      </tr></thead>
      <tbody>{doc.lines.map((line,i) => <tr key={`${line.code}-${i}`} className="border-b border-slate-300">
        <td className="py-2 pr-2">{line.code}</td><td>{line.description}</td><td className="text-right">{line.qty}</td>
        <td className="text-right pl-2 whitespace-nowrap">{rands(line.unit_cents)}</td><td className="text-right pl-2 whitespace-nowrap">{rands(line.total_cents)}</td>
      </tr>)}</tbody>
    </table>
    <div className="break-inside-avoid mt-4 space-y-1">
      {doc.note && <p className="whitespace-pre-wrap">{doc.note}</p>}
      {doc.delivery?.address && <p>Delivery to {doc.delivery.address}{doc.delivery.km ? ` · ${doc.delivery.km} km` : ""}</p>}
      {doc.hire && <p>Hire {printedDate(doc.hire.start,"UTC")} to {printedDate(doc.hire.end,"UTC")} · {doc.hire.days} day(s)</p>}
      <dl className="ml-auto mt-4 max-w-xs">
        {totals.filter(([,value]) => value !== null).map(([label,value]) => <div key={label} className="flex justify-between gap-3 py-0.5">
          <dt>{label}</dt><dd className="font-semibold whitespace-nowrap">{value}</dd>
        </div>)}
      </dl>
    </div>
    {!quote && (issuer.bank || doc.payment) && <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4 mt-6">
      {issuer.bank && <Details title="Banking details" rows={[["Bank",issuer.bank.name],["Account name",issuer.bank.account_name],
        ["Account type",issuer.bank.type],["Account number",issuer.bank.number]]} />}
      {doc.payment && <Details title="Payment received" rows={[
        ["Method",doc.payment.method && PAYMENT_METHOD_LABELS[doc.payment.method]],["Reference",doc.payment.reference],
        ["Date",printedDate(doc.payment.paid_at)],
      ]} />}
    </div>}
    {Boolean(doc.payments?.length) && <section className="mt-6">
      <h2 className="font-semibold">Payment history</h2>
      <ul>{doc.payments?.map(entry => <li key={entry.id} className="break-inside-avoid">
        {printedDate(entry.received_on,"UTC")} · {entry.entry_kind === "refund" ? "Refund" : "Payment"} {rands(entry.amount_cents)} · {
          PAYMENT_METHOD_LABELS[entry.method as keyof typeof PAYMENT_METHOD_LABELS] ?? REFUND_METHOD_LABELS[entry.method as keyof typeof REFUND_METHOD_LABELS] ?? entry.method
        } · {entry.reference}
      </li>)}</ul>
    </section>}
    <footer className="mt-6 border-t border-black pt-3">
      {qr && <div className="flex gap-3 items-center mb-2">
        {/* A data URL decoded before the print dialog opens. */}
        <img src={qr} width={126} height={126} alt="QR code for Take More's Google reviews" /><span>Review Take More on Google</span>
      </div>}
      {doc.kind === "invoice" && doc.warranty_notice && <p className="mb-2 text-xs">{doc.warranty_notice}</p>}
      <p className="text-xs">{quote ? "No VAT charged." : "Not a VAT vendor, so no VAT is charged and this is not a tax invoice."}</p>
    </footer>
  </main>;
}
