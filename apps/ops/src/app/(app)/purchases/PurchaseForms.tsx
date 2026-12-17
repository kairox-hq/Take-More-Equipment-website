"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button, Field, Input, Select, Textarea } from "@takemore/ui";
import { centsToRands, randsExact } from "@takemore/core";
import {
  addPayment, correctPurchase, findPurchaseStock, issueForm, recordDisposal,
  saveBatch, saveLine, saveSeller, searchSellers,
} from "./actions";
import {
  IDENTITY_CHECKS, localPurchaseDate, PURCHASE_PAYMENT_METHODS, purchaseDate, purchaseLink,
  type Purchase, type PurchaseLine, type PurchasePayment, type PurchaseResult, type RegisterUnit,
  type Seller, type SellerMatch, type StockChoice, type VisitDetails,
} from "@/lib/purchase-types";

const primary = "inline-flex items-center rounded-xl bg-accent text-background px-4 py-2.5 text-sm font-medium hover:opacity-90";
const muted = "text-xs text-muted";
const connectionError = "Could not reach OPS. Try again.";

type FormAction = (data: FormData) => Promise<PurchaseResult<void | { href: string }>>;

function ActionForm({ submit, action, children, danger = false, reset = false, onSaved }: {
  submit: string; action: FormAction; children?: ReactNode;
  danger?: boolean; reset?: boolean; onSaved?: () => void;
}) {
  const router = useRouter();
  const requestId = useRef<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const element = event.currentTarget;
    const data = new FormData(element);
    requestId.current ??= crypto.randomUUID();
    data.set("request_id", requestId.current);
    setPending(true);
    setError("");
    setSaved(false);
    try {
      const result = await action(data);
      if (!result.ok) return setError(result.error);
      if (reset) element.reset();
      requestId.current = undefined;
      setSaved(true);
      onSaved?.();
      if (result.data?.href) router.push(result.data.href);
      router.refresh();
    } catch {
      setError(connectionError);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handle} className="space-y-3" autoComplete="off">
      <fieldset disabled={pending} className="space-y-3 min-w-0">
        {children}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" loading={pending} variant={danger ? "danger" : "primary"}>{submit}</Button>
          {saved && <span role="status" className={muted}>Saved</span>}
        </div>
        {error && <p role="alert" className="text-sm text-status-sold">{error}</p>}
      </fieldset>
    </form>
  );
}

export function SellerSearch({ selectable = false, initial, onSelect }: {
  selectable?: boolean;
  initial?: Pick<Seller, "id" | "full_name">;
  onSelect?: (sellerId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SellerMatch[] | null>(null);
  const [chosen, setChosen] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function search() {
    if (pending || query.trim().length < 2) return;
    setPending(true);
    setError("");
    setResults(null);
    try {
      const result = await searchSellers(query);
      if (!result.ok) return setError(result.error);
      setResults(result.data);
    } catch {
      setError(connectionError);
    } finally {
      setPending(false);
    }
  }

  if (chosen && selectable) return (
    <div className="flex items-center justify-between gap-3 border border-border p-3 rounded-xl">
      <input type="hidden" name="seller_id" value={chosen.id} />
      <p className="min-w-0 text-sm [overflow-wrap:anywhere]">{chosen.full_name}</p>
      <Button type="button" variant="ghost" onClick={() => setChosen(undefined)}>Change seller</Button>
    </div>
  );

  return (
    <div className="space-y-2">
      <Field label="Find a seller" hint="Name, telephone or ID / passport">
        <div className="flex gap-2">
          <Input value={query} onChange={event => setQuery(event.target.value)} maxLength={120} autoComplete="off"
            onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void search(); } }} />
          <Button type="button" variant="secondary" disabled={query.trim().length < 2} loading={pending} onClick={search}>Find</Button>
        </div>
      </Field>
      {error && <p role="alert" className="text-sm text-status-sold">{error}</p>}
      {results?.length === 0 && <p role="status" className={muted}>No matching sellers.</p>}
      {!!results?.length && (
        <ul className="divide-y divide-white/5">
          {results.map(seller => (
            <li key={seller.id} className="flex justify-between items-center gap-2 py-2">
              <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
                {seller.full_name}
                <span className="block text-xs text-muted">
                  {seller.document_type === "id" ? "ID" : "Passport"} ending {seller.document_end} · Tel ending {seller.phone_end}
                </span>
              </span>
              {selectable
                ? <Button type="button" variant="secondary" onClick={() => { setChosen(seller); onSelect?.(seller.id); }}>Select</Button>
                : <Link className={purchaseLink} href={`/purchases/sellers/${seller.id}`}>Open</Link>}
            </li>
          ))}
        </ul>
      )}
      <Link href="/purchases/sellers/new" className="inline-block text-sm text-accent hover:underline">Add a seller</Link>
    </div>
  );
}

export function SellerEditor({ seller }: { seller?: Seller }) {
  const [type, setType] = useState(seller?.document_type ?? "id");
  return (
    <ActionForm submit={seller ? "Save seller" : "Save seller and start purchase"} action={saveSeller.bind(null, seller?.id ?? null)}>
      <Field label="Full name" required><Input name="full_name" defaultValue={seller?.full_name} required minLength={2} maxLength={180} /></Field>
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="Document type" required>
          <Select name="document_type" value={type} onChange={event => setType(event.target.value)}>
            <option value="id">ID</option><option value="passport">Passport</option>
          </Select>
        </Field>
        <Field label="Issuing country" hint="Two-letter code" required>
          <Input name="issuing_country" defaultValue={seller?.issuing_country ?? "ZA"} required pattern="[A-Za-z]{2}" maxLength={2} className="uppercase" />
        </Field>
        <Field label={type === "passport" ? "Passport number" : "ID number"} required>
          <Input name="document_number" defaultValue={seller?.document_number} required minLength={3} maxLength={50} spellCheck={false} />
        </Field>
      </div>
      <Field label="Physical address" required>
        <Textarea name="address" rows={2} defaultValue={seller?.address} required minLength={5} maxLength={500} />
      </Field>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Telephone" required><Input name="telephone" type="tel" defaultValue={seller?.telephone} required minLength={7} maxLength={40} /></Field>
        <Field label="Email" hint="Optional"><Input name="email" type="email" defaultValue={seller?.email ?? ""} maxLength={254} /></Field>
      </div>
    </ActionForm>
  );
}

export function BatchEditor({ batch, initialSeller, currentStaff, staff, localNow }: {
  batch?: Purchase;
  initialSeller?: Pick<Seller, "id" | "full_name">;
  currentStaff: string;
  staff: { user_id: string; full_name: string; active: boolean }[];
  localNow: string;
}) {
  const [staffId, setStaffId] = useState(batch ? batch.staff_id ?? "" : currentStaff);
  const [identityCheck, setIdentityCheck] = useState(batch?.identity_check ?? "pending");
  const [sellerId, setSellerId] = useState(initialSeller?.id);
  const [initialPayment, setInitialPayment] = useState("");
  const paymentEntered = Number(initialPayment.replace(",", ".")) > 0;
  return (
    <ActionForm submit={batch ? "Save purchase details" : "Create purchase"} action={saveBatch.bind(null, batch?.id ?? null)}>
      <SellerSearch initial={initialSeller} selectable onSelect={selected => {
        if (selected !== sellerId) setIdentityCheck(selected === batch?.seller_id ? batch.identity_check : "pending");
        setSellerId(selected);
      }} />
      {batch && (
        <label className="text-xs text-muted flex items-center gap-2">
          <input type="checkbox" name="refresh_seller" className="accent-accent" />
          Refresh seller details. Record a new identity check if their ID or passport changes.
        </label>
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Purchase date and time" required hint="South Africa">
          <Input type="datetime-local" name="purchased_at" required defaultValue={batch ? localPurchaseDate(batch.purchased_at) : localNow} />
        </Field>
        <Field label="Identity verification" required>
          <Select name="identity_check" value={identityCheck} onChange={event => setIdentityCheck(event.target.value)} required>
            <option value="">Choose a method</option>
            {Object.entries(IDENTITY_CHECKS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        <Field label="Staff member" required>
          <Select name="staff_id" value={staffId} onChange={event => setStaffId(event.target.value)}>
            {staff.filter(person => person.active || person.user_id === batch?.staff_id).map(person =>
              <option value={person.user_id} key={person.user_id}>{person.full_name}</option>
            )}
            <option value="">Enter a name from an older record</option>
          </Select>
        </Field>
        {!staffId && (
          <Field label="Staff name from the original record" required>
            <Input name="staff_name" defaultValue={batch?.staff_name} required maxLength={180} />
          </Field>
        )}
        <Field label="Paper form reference" hint="Optional">
          <Input name="paper_reference" defaultValue={batch?.paper_reference ?? ""} maxLength={100} />
        </Field>
        <MoneyField name="price" label="Agreed purchase price" cents={batch?.price_cents} required />
        {!batch && (
          <Field label="Amount already paid" hint="Rand">
            <Input name="initial_paid" inputMode="decimal" value={initialPayment} onChange={event => setInitialPayment(event.target.value)} />
          </Field>
        )}
      </div>
      <VisitDetailsFields
        key={sellerId}
        details={(sellerId === batch?.seller_id ? batch?.visit_details ?? {} : {}) as VisitDetails}
        identityCheck={identityCheck}
        staff={staff}
      />
      {!batch && paymentEntered && (
        <div className="grid sm:grid-cols-2 gap-3">
          <PaymentMethod name="initial_method" />
          <Field label="Payment reference"><Input name="initial_reference" maxLength={160} /></Field>
        </div>
      )}
    </ActionForm>
  );
}

function VisitDetailsFields({ details, identityCheck, staff }: {
  details: VisitDetails; identityCheck: string; staff: { user_id: string; full_name: string }[];
}) {
  const [capacity, setCapacity] = useState(details.seller_capacity ?? "");
  return (
    <details className="border border-border rounded-xl p-3" open={identityCheck === "other" ? true : undefined}>
      <summary className="cursor-pointer text-sm text-accent">Visit agreement details</summary>
      <div className="mt-3 space-y-3">
        {identityCheck === "other" && (
          <Field label="Original identity document checked" required>
            <Input name="identity_other" defaultValue={details.identity_other} required maxLength={120} />
          </Field>
        )}
        <div className="grid sm:grid-cols-2 gap-3">
          {identityCheck !== "pending" && (
            <>
              <Field label="Identity matched">
                <Select name="identity_matched" defaultValue={details.identity_matched === undefined ? "" : details.identity_matched ? "yes" : "no"}>
                  <option value="">Not recorded</option><option value="yes">Yes</option><option value="no">No</option>
                </Select>
              </Field>
              <Field label="Identity checked by">
                <Input name="identity_checked_by" list="purchase-identity-staff" defaultValue={details.identity_checked_by} maxLength={180} />
                <datalist id="purchase-identity-staff">
                  {staff.map(person => <option key={person.user_id} value={person.full_name} />)}
                </datalist>
              </Field>
            </>
          )}
          <Field label="Seller capacity">
            <Select name="seller_capacity" value={capacity} onChange={event => setCapacity(event.target.value as typeof capacity)}>
              <option value="">Not recorded</option><option value="owner">Owner</option>
              <option value="representative">Authorised representative</option>
            </Select>
          </Field>
          <Field label="Balance due date"><Input name="balance_due_on" type="date" defaultValue={details.balance_due_on} /></Field>
        </div>
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" className="accent-accent" name="paper_id_copy_retained" defaultChecked={details.paper_id_copy_retained} />
          ID copy kept separately on paper. Uploaded ID copies are marked automatically.
        </label>
        {capacity === "representative" && (
          <Field label="Owner and authorisation details">
            <Textarea name="authority_details" defaultValue={details.authority_details} maxLength={400} rows={2} />
          </Field>
        )}
        <Field label="Source, ownership evidence, finance or third-party claims">
          <Textarea name="ownership_notes" defaultValue={details.ownership_notes} maxLength={700} rows={2} />
        </Field>
        <Field label="Other agreed terms">
          <Textarea name="agreed_terms" defaultValue={details.agreed_terms} maxLength={600} rows={2} />
        </Field>
        <Field label="Signed date and time" hint="South Africa">
          <Input name="signed_at" type="datetime-local" defaultValue={details.signed_at ? localPurchaseDate(details.signed_at) : ""} />
        </Field>
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" name="seller_received_copy" className="accent-accent" defaultChecked={details.seller_received_copy} />
          Seller received a copy
        </label>
      </div>
    </details>
  );
}

function MoneyField({ name, label, cents, required }: {
  name: string; label: string; cents?: number | null; required?: boolean;
}) {
  return (
    <Field label={label} hint="Rand" required={required}>
      <Input name={name} inputMode="decimal" required={required}
        defaultValue={cents === null || cents === undefined ? "" : centsToRands(cents).toFixed(2)} />
    </Field>
  );
}

function PaymentMethod({ name = "method" }: { name?: string }) {
  return (
    <Field label="Payment method" required>
      <Select name={name} required defaultValue="">
        <option value="">Choose a method</option>
        {Object.entries(PURCHASE_PAYMENT_METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Select>
    </Field>
  );
}

export function PaymentEditor({ purchaseId, localNow }: { purchaseId: string; localNow: string }) {
  return (
    <ActionForm submit="Record payment" reset action={addPayment.bind(null, purchaseId)}>
      <div className="grid sm:grid-cols-2 gap-3">
        <MoneyField name="amount" label="Amount paid" required />
        <Field label="Payment date and time" required hint="South Africa">
          <Input type="datetime-local" name="paid_at" defaultValue={localNow} required />
        </Field>
        <PaymentMethod />
        <Field label="Payment reference"><Input name="reference" maxLength={160} /></Field>
      </div>
    </ActionForm>
  );
}

function StockLookup({ onFind }: { onFind: (stock: StockChoice | null) => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function search() {
    if (!code.trim() || pending) return;
    setPending(true);
    setError("");
    onFind(null);
    try {
      const result = await findPurchaseStock(code);
      if (!result.ok) return setError(result.error);
      onFind(result.data);
      if (!result.data) setError("No stock item found for that code.");
    } catch {
      setError(connectionError);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-2">
      <Field label="OPS stock or unit code" hint="Sold items can be linked">
        <div className="flex gap-2">
          <Input value={code} onChange={event => setCode(event.target.value)} placeholder="A202" maxLength={20}
            onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void search(); } }} />
          <Button type="button" variant="secondary" disabled={!code.trim()} loading={pending} onClick={search}>Find</Button>
        </div>
      </Field>
      {error && <p role="alert" className="text-sm text-status-sold">{error}</p>}
    </div>
  );
}

export function LineEditor({ purchaseId, line }: { purchaseId: string; line?: PurchaseLine }) {
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [stock, setStock] = useState<StockChoice | null>(null);
  const [serial, setSerial] = useState(0);

  function saved() {
    if (!line) {
      setStock(null);
      setSerial(value => value + 1);
    }
  }

  return (
    <ActionForm key={serial} submit={line ? "Save item details and costs" : mode === "existing" ? "Link stock" : "Create stock and link"}
      action={saveLine.bind(null, purchaseId, line?.id ?? null)} onSaved={saved}>
      {!line && (
        <>
          <Field label="Add an item">
            <Select value={mode} onChange={event => { setStock(null); setMode(event.target.value === "new" ? "new" : "existing"); }}>
              <option value="existing">Link existing stock</option><option value="new">Create new stock</option>
            </Select>
          </Field>
          {mode === "existing" && <StockLookup onFind={setStock} />}
        </>
      )}
      {mode === "existing" && !line && stock && (
        <fieldset className="rounded-xl border border-border p-3 space-y-2">
          <legend className="px-2 text-sm">{stock.sku} · {stock.title}</legend>
          <input type="hidden" name="item_id" value={stock.id} />
          {!stock.units.length && <p className={muted}>No active units match that code.</p>}
          {stock.more && <p className={muted}>Showing the first 100 units. Enter a full unit code to find another unit.</p>}
          {stock.units.map(unit => (
            <label key={unit.id} className="flex gap-2 items-center text-sm">
              <input type="checkbox" name="unit_id" value={unit.id} disabled={!unit.available}
                defaultChecked={stock.units.length === 1 && unit.available} className="accent-accent" />
              {unit.code} · {unit.status.replaceAll("_", " ")}
              {!unit.available && <span className={muted}>Already assigned</span>}
            </label>
          ))}
        </fieldset>
      )}
      {mode === "new" && !line && (
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Stock collection" required>
            <Select name="segment" required defaultValue="">
              <option value="">Choose a collection</option>
              <option value="industrial-kitchen">Catering Equipment</option><option value="homestaging">Furniture & Home</option>
            </Select>
          </Field>
          <Field label="Quantity" required><Input name="quantity" type="number" min={1} max={10000} step={1} defaultValue={1} required /></Field>
        </div>
      )}
      {(line || stock || mode === "new") && (
        <div className="space-y-3" key={stock?.id ?? mode}>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Item number on paper"><Input name="paper_item_number" defaultValue={line?.paper_item_number ?? ""} maxLength={80} /></Field>
            <Field label="Condition" required>
              <Input name="condition" defaultValue={line?.condition ?? stock?.condition_grade ?? ""} maxLength={200} required />
            </Field>
            <Field label="Brand"><Input name="brand" defaultValue={line?.brand ?? stock?.brand ?? ""} maxLength={160} /></Field>
            <Field label="Model"><Input name="model" defaultValue={line?.model ?? stock?.model ?? ""} maxLength={160} /></Field>
          </div>
          <Field label="Description" required>
            <Textarea name="description" rows={2} required minLength={2} maxLength={1200}
              defaultValue={line?.description ?? stock?.description ?? stock?.title ?? ""} />
          </Field>
          <Field label="Serial number or identifying features" required>
            <Input name="identifying_features" defaultValue={line?.identifying_features ?? ""} required minLength={2} maxLength={400} />
          </Field>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <MoneyField name="price" label="Purchase cost for this line" cents={line?.price_cents} />
            <MoneyField name="transport" label="Transport" cents={line?.transport_cents} />
            <MoneyField name="cleaning" label="Cleaning" cents={line?.cleaning_cents} />
            <MoneyField name="repairs" label="Repairs" cents={line?.repairs_cents} />
            <Field label="Repair description"><Input name="repairs_note" maxLength={400} defaultValue={line?.repairs_note ?? ""} /></Field>
            <MoneyField name="other" label="Other costs" cents={line?.other_cents} />
            <Field label="Other cost description"><Input name="other_note" maxLength={400} defaultValue={line?.other_note ?? ""} /></Field>
          </div>
        </div>
      )}
    </ActionForm>
  );
}

export function Correction({ purchaseId, kind, recordId, label }: {
  purchaseId: string; kind: "purchase" | "line" | "payment" | "document"; recordId: string; label: string;
}) {
  return (
    <details className="mt-2">
      <summary className="text-xs text-muted cursor-pointer">{label}</summary>
      <div className="mt-2">
        <ActionForm submit={label} danger action={correctPurchase.bind(null, purchaseId, kind, recordId)}>
          <Field label="Reason" required><Input name="reason" required minLength={3} maxLength={400} /></Field>
        </ActionForm>
      </div>
    </details>
  );
}

export function DisposalEditor({ purchaseId, unit, localNow }: {
  purchaseId: string; unit: RegisterUnit; localNow: string;
}) {
  if (!unit.line_id || !unit.unit_id) return null;
  const recipient = unit.disposal_recipient as Record<string, string> | null;
  const date = unit.sold_at ?? unit.disposed_at;
  return (
    <details className="mt-1">
      <summary className={`${muted} cursor-pointer`}>Record disposal details</summary>
      <div className="mt-2">
        <ActionForm submit="Save disposal" action={recordDisposal.bind(null, purchaseId, unit.line_id, unit.unit_id)}>
          <Field label="Date and time" required hint="South Africa">
            <Input name="disposed_at" type="datetime-local" required readOnly={!!unit.sold_at}
              defaultValue={date ? localPurchaseDate(date) : localNow} />
          </Field>
          <Field label="How it was disposed of" required>
            <Textarea name="disposal_details" rows={2} required minLength={3} maxLength={1000} defaultValue={unit.disposal_details ?? (unit.sold_at ? "Sold" : "")} />
          </Field>
          <Field label="Staff member who handled the disposal"><Input name="disposal_staff" maxLength={180} defaultValue={unit.disposal_staff ?? ""} /></Field>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Recipient name"><Input name="recipient_name" maxLength={180} defaultValue={recipient?.full_name ?? unit.buyer_name ?? ""} /></Field>
            <Field label="Recipient telephone"><Input name="recipient_telephone" maxLength={40} defaultValue={recipient?.telephone ?? unit.buyer_phone ?? ""} /></Field>
            <Field label="Recipient ID or passport"><Input name="recipient_document" maxLength={50} defaultValue={recipient?.document_number ?? ""} /></Field>
            <Field label="How identity was verified"><Input name="recipient_identity_check" maxLength={160} defaultValue={recipient?.identity_check ?? ""} /></Field>
          </div>
          <Field label="Recipient address"><Textarea name="recipient_address" rows={2} maxLength={500} defaultValue={recipient?.address ?? ""} /></Field>
        </ActionForm>
      </div>
    </details>
  );
}

export function IssueForm({ purchaseId, payments, initialSelection }: {
  purchaseId: string; payments: PurchasePayment[]; initialSelection: string[];
}) {
  return (
    <ActionForm submit="Generate purchase PDF" action={issueForm.bind(null, purchaseId)}>
      {payments.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-xs text-muted">Select the payments this form acknowledges</legend>
          {payments.map(payment => (
            <label key={payment.id} className="flex items-start gap-2 text-xs">
              <input type="checkbox" name="acknowledged_payment" value={payment.id} className="mt-0.5 accent-accent"
                defaultChecked={initialSelection.includes(payment.id)} />
              <span>
                {randsExact(payment.amount_cents)} · {PURCHASE_PAYMENT_METHODS[payment.method]}<br />
                <span className="text-muted">{purchaseDate(payment.paid_at)}{payment.reference ? ` · ${payment.reference}` : ""}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
    </ActionForm>
  );
}

export function NewPurchaseLink({ sellerId }: { sellerId?: string }) {
  return <Link href={sellerId ? `/purchases/new?seller=${sellerId}` : "/purchases/new"} className={primary}>New purchase</Link>;
}
