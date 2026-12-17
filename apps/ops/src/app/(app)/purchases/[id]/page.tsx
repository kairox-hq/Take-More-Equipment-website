import Link from "next/link";
import { notFound } from "next/navigation";
import { randsExact } from "@takemore/core";
import { Panel } from "@takemore/ui";
import { requireStaff } from "@/lib/supabase";
import { purchaseDetail, requirePurchases, uuid } from "@/lib/purchases";
import {
  DOCUMENT_CATEGORIES, IDENTITY_CHECKS, localPurchaseDate, PURCHASE_PAYMENT_METHODS, purchaseDate, purchaseLink,
  purchaseLineReference, type PurchaseLine, type RegisterUnit, type SellerSnapshot, type VisitPurchaseFormSnapshot,
} from "@/lib/purchase-types";
import { BatchEditor, Correction, DisposalEditor, IssueForm, LineEditor, PaymentEditor } from "../PurchaseForms";
import { EvidenceUploader, RetryDocument } from "../PurchaseEvidence";
import PurchaseHistory from "../PurchaseHistory";

export const dynamic = "force-dynamic";

function Money({ label, amount }: { label: string; amount: number | null }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-medium tabular-nums">{amount === null ? "—" : randsExact(amount)}</dd>
    </div>
  );
}

function ItemLine({ line, units, editable, localNow, reference }: {
  line: PurchaseLine; units: RegisterUnit[]; editable: boolean; localNow: string; reference: string;
}) {
  return (
    <li className="py-4 space-y-3">
      <header className="flex flex-wrap justify-between gap-2">
        <div>
          <p className="text-sm font-medium">{line.stock_code} · {line.description}</p>
          <p className="text-xs text-muted mt-1">
            {reference} · {line.paper_item_number && `Paper item ${line.paper_item_number} · `}
            {line.quantity} {line.quantity === 1 ? "unit" : "units"} · {line.condition}
          </p>
          <p className="text-xs text-muted">{[line.brand, line.model, line.identifying_features].filter(Boolean).join(" · ")}</p>
        </div>
        <Link className="text-sm text-accent" href={`/items/${line.item_id}`}>Stock and photos ↗</Link>
      </header>
      <p className="text-xs text-muted">{line.posts_to_stock ? "Included in stock costs" : "Existing stock costs are recorded in Stock"}</p>
      {line.void_reason && <p className="text-sm text-status-sold">Link removed · {line.void_reason}</p>}
      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
        <Money label="Purchase cost" amount={line.price_cents} />
        <Money label="Additional costs" amount={line.separate_costs_cents} />
        <Money label="Total cost" amount={line.total_cost_cents} />
        {line.quantity > 1 && line.total_cost_cents !== null &&
          <Money label="Average per unit" amount={Math.round(line.total_cost_cents / line.quantity)} />}
      </dl>
      {!!units.length && (
        <ul className="grid gap-2">
          {units.map(unit => (
            <li key={unit.unit_id} className="rounded-lg bg-white/5 px-3 py-2 text-xs">
              <p>
                {unit.unit_code}
                {unit.sold_at
                  ? ` · Sold ${purchaseDate(unit.sold_at)}${unit.sale_reference ? ` · ${unit.sale_reference}` : ""}`
                  : unit.disposed_at ? ` · Disposed ${purchaseDate(unit.disposed_at)}`
                    : unit.retired_at || unit.item_deleted_at ? " · Removed from stock" : ` · ${unit.stock_status?.replaceAll("_", " ") ?? "Status unavailable"}`}
                {unit.released_at && " · Released from purchase"}
              </p>
              {unit.disposal_details && <p className="mt-1 text-muted">{unit.disposal_details}</p>}
              {editable && !line.void_reason && !unit.released_at &&
                (unit.sold_at || unit.stock_status === "sold" || unit.stock_status === "handed_over" || unit.retired_at || unit.item_deleted_at) && <DisposalEditor unit={unit} purchaseId={line.purchase_id} localNow={localNow} />}
            </li>
          ))}
        </ul>
      )}
      {editable && !line.void_reason && (
        <>
          <details>
            <summary className="cursor-pointer text-sm text-accent">Edit item and costs</summary>
            <div className="mt-3">
              <LineEditor key={line.updated_at} line={line} purchaseId={line.purchase_id} />
            </div>
          </details>
          <Correction label="Remove this link" kind="line" recordId={line.id} purchaseId={line.purchase_id} />
        </>
      )}
    </li>
  );
}

export default async function PurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const client = await requirePurchases();
  const { id } = await params;
  if (!uuid(id)) notFound();
  const [record, staff] = await Promise.all([purchaseDetail(client, id), requireStaff()]);
  if (!record) notFound();

  const { batch, lines, units, payments, documents, forms, history } = record;
  const seller = batch.seller_snapshot as SellerSnapshot;
  const editable = batch.void_reason === null;
  const activeLines = lines.filter(line => !line.void_reason);
  const activePayments = payments.filter(payment => !payment.void_reason);
  const latest = record.latest as Partial<VisitPurchaseFormSnapshot> | undefined;
  const currentSellerForm = latest?.template_version === 2 && latest.seller_id === batch.seller_id &&
    latest.seller?.document_number === seller.document_number &&
    latest.seller.document_type === seller.document_type && latest.seller.issuing_country === seller.issuing_country;
  const initialSelection = currentSellerForm
    ? (latest.payments ?? []).map(payment => payment.id)
    : activePayments.filter(payment => payment.id === batch.id).map(payment => payment.id);
  const allocated = activeLines.reduce((sum, line) => sum + (line.price_cents ?? 0), 0);
  const additional = activeLines.reduce((sum, line) => sum + (line.separate_costs_cents ?? 0), 0);
  const remaining = batch.price_cents - allocated;
  const now = localPurchaseDate();
  const pending = documents.filter(document => !document.ready_at && !document.archived_reason);
  const href = `/api/purchases/${id}`;

  return (
    <div className="max-w-6xl space-y-4 [overflow-wrap:anywhere]">
      <Link href="/purchases" className="text-sm text-accent">← Purchases</Link>
      <header className="flex flex-wrap gap-3 items-center justify-between">
        <div>
          <h1 className="text-2xl font-medium tracking-tight">{batch.purchase_number}</h1>
          <p className="text-sm text-muted">{purchaseDate(batch.purchased_at)} · {batch.staff_name}</p>
        </div>
        <form action="/api/purchases/register" method="post" target="_blank">
          <input type="hidden" name="purchase_id" value={batch.id} />
          <button type="submit" name="format" value="pdf" className={purchaseLink}>Print register entry</button>
        </form>
      </header>
      {batch.void_reason && <p className="text-sm text-status-sold">Voided · {batch.void_reason}</p>}

      <div className="grid xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4 items-start">
        <div className="space-y-4">
          <Panel title="Purchase details">
            <div className="text-sm space-y-1">
              <Link href={`/purchases/sellers/${batch.seller_id}`} className="text-accent">{seller.full_name}</Link>
              <p className="whitespace-pre-wrap">{seller.address}</p>
              <p className="text-xs text-muted">{seller.telephone}{seller.email && ` · ${seller.email}`}</p>
              <p className="text-xs text-muted">
                {seller.document_type === "id" ? "ID" : "Passport"} ending {seller.document_number.slice(-4)} · {IDENTITY_CHECKS[batch.identity_check]}
              </p>
              {batch.paper_reference && <p className="text-xs text-muted">Paper reference {batch.paper_reference}</p>}
            </div>
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4">
              <Money label="Agreed price" amount={batch.price_cents} />
              <Money label="Paid to seller" amount={batch.paid_cents} />
              <Money label="Outstanding" amount={batch.balance_cents} />
            </dl>
            {editable && (
              <details className="mt-4">
                <summary className="text-sm text-accent cursor-pointer">Edit purchase details</summary>
                <div className="mt-3">
                  <BatchEditor key={batch.updated_at} batch={batch} initialSeller={{ id: batch.seller_id, full_name: seller.full_name }}
                    currentStaff={staff.userId} staff={record.staff} localNow={now} />
                </div>
              </details>
            )}
          </Panel>

          <Panel title="Items and costs">
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 pb-3">
              <Money label="Allocated purchase cost" amount={allocated} />
              <Money label="Additional costs" amount={additional} />
              <Money label={remaining < 0 ? "Over-allocated" : "Purchase price unallocated"} amount={Math.abs(remaining)} />
            </dl>
            {activeLines.some(line => line.price_cents === null) && <p className="text-xs text-muted">Some item purchase costs are still blank.</p>}
            {lines.length > 0 && (
              <ul className="divide-y divide-white/5">
                {lines.map(line => <ItemLine key={line.id} line={line} units={units.filter(unit => unit.line_id === line.id)}
                  reference={purchaseLineReference(batch.purchase_number ?? "", line.form_line_number)} editable={editable} localNow={now} />)}
              </ul>
            )}
            {editable && (
              <details className="mt-2">
                <summary className="text-sm text-accent cursor-pointer">Add or link an item</summary>
                <div className="mt-3"><LineEditor purchaseId={id} /></div>
              </details>
            )}
          </Panel>

          <Panel title="Documents and photos">
            {documents.length > 0 && (
              <ul className="divide-y divide-white/5 mb-4">
                {documents.map(document => (
                  <li className="py-3" key={document.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm break-words">{document.file_name}</p>
                        <p className="text-xs text-muted">{DOCUMENT_CATEGORIES[document.category]}
                          {document.line_id && ` · ${lines.find(line => line.id === document.line_id)?.stock_code ?? "Item"}`}
                          {document.archived_reason && ` · Archived: ${document.archived_reason}`}
                          {!document.ready_at && !document.archived_reason && " · Incomplete upload"}
                        </p>
                      </div>
                      {document.ready_at
                        ? <a href={`${href}/documents/${document.id}`} className={purchaseLink}>Download</a>
                        : editable && !document.archived_reason && <RetryDocument purchaseId={id} documentId={document.id} />}
                    </div>
                    {editable && !document.archived_reason && (
                      <Correction label={document.ready_at ? "Archive document" : "Close incomplete upload"}
                        purchaseId={id} recordId={document.id} kind="document" />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {pending.length > 0 && <p className="text-xs text-muted mb-3">Incomplete uploads stay unavailable until their backup is verified.</p>}
            {editable && <EvidenceUploader purchaseId={id} lines={activeLines} />}
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel title="Purchase agreement & receipt">
            {editable && !activeLines.length && <p className="text-xs text-muted mb-3">
              Print the numbered form with blank item lines for the visit.
            </p>}
            {editable && <IssueForm purchaseId={id} payments={activePayments} initialSelection={initialSelection} />}
            {forms.length > 0 && (
              <ul className="divide-y divide-white/5 mt-3">
                {forms.map((form, index) => (
                  <li key={form.id} className="py-3 space-y-2 text-sm">
                    <p>{batch.purchase_number} · Revision {form.revision}</p>
                    <p className="text-xs text-muted">
                      {purchaseDate(form.issued_at)}
                      {(index > 0 || !currentSellerForm) && " · Archived revision"}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <a href={`${href}/forms/${form.id}`} target="_blank" rel="noreferrer" className={purchaseLink}>Open / print</a>
                      <a href={`${href}/forms/${form.id}?download=1`} className={purchaseLink}>
                        {index > 0 || !currentSellerForm ? "Download archived PDF" : "Download PDF"}
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Payments">
            {!payments.length && <p className="text-sm text-muted">No payments recorded.</p>}
            <ul className="divide-y divide-white/5">
              {payments.map(payment => (
                <li key={payment.id} className="py-3">
                  <p className="text-sm">{randsExact(payment.amount_cents)} · {PURCHASE_PAYMENT_METHODS[payment.method]}</p>
                  <p className="text-xs text-muted">{purchaseDate(payment.paid_at)}{payment.reference && ` · ${payment.reference}`}</p>
                  {payment.void_reason
                    ? <p className="text-xs text-status-sold">Reversed · {payment.void_reason}</p>
                    : editable && <Correction label="Reverse entry" purchaseId={id} kind="payment" recordId={payment.id} />}
                </li>
              ))}
            </ul>
            {editable && (batch.balance_cents ?? 0) > 0 && (
              <details className="mt-3">
                <summary className="text-sm text-accent cursor-pointer">Add a payment</summary>
                <div className="mt-3"><PaymentEditor purchaseId={id} localNow={now} /></div>
              </details>
            )}
          </Panel>
          <Panel title="Recent changes">
            <PurchaseHistory entries={history} />
            {editable && <Correction label="Void this purchase" kind="purchase" recordId={id} purchaseId={id} />}
          </Panel>
        </div>
      </div>
    </div>
  );
}
