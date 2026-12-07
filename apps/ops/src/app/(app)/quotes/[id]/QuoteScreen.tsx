"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, Panel, RandInput } from "@takemore/ui";
import { QUOTE_STOCK_TERMS, randsExact as rands } from "@takemore/core";
import type { OrderDetail } from "@/lib/orders";
import CustomerPicker from "../../orders/[id]/CustomerPicker";
import ProductPicker from "../../orders/[id]/ProductPicker";
import { addQuoteUnits, changeQuoteLine, convertQuote, createQuoteCustomer, discardQuote, editQuoteCustomer, issueQuote, selectQuoteCustomer } from "../actions";

type Quote = { id: string; code: string; issued_at: string | null; converted_order_id: string | null; lead: OrderDetail["lead"] };
type Line = { id: string; unit_code: string; description: string; price_cents: number };
type Result = { ok: boolean; message?: string };

export default function QuoteScreen({ quote, lines }: { quote: Quote; lines: Line[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const closed = quote.issued_at !== null;
  const total = lines.reduce((sum, line) => sum + line.price_cents, 0);

  const run = async (action: () => Promise<{ ok: true; notice?: string; orderId?: string } | { ok: false; error: string }>, onSuccess?: () => void) => {
    setBusy(true);
    try {
      const result = await action();
      setResult(result.ok ? { ok: true, message: result.notice } : { ok: false, message: result.error });
      if (!result.ok) return;
      if (result.orderId) router.push(`/orders/${result.orderId}`);
      onSuccess?.();
    } catch {
      setResult({ ok: false, message: "Could not confirm the result. Refresh before trying again." });
    } finally {
      setBusy(false);
    }
  };

  return <div className="max-w-4xl space-y-4">
    <header>
      <Link href="/quotes" className="text-xs text-muted hover:text-white">← Quotes</Link>
      <h1 className="text-xl font-medium mt-2">{quote.code}</h1>
      <p className="text-sm text-muted mt-1">{QUOTE_STOCK_TERMS}</p>
    </header>
    {result?.message && <p role={result.ok ? "status" : "alert"} className={result.ok ? "text-sm text-accent" : "text-sm text-status-sold"}>{result.message}</p>}
    <Panel title="1. Products">
      {!closed && <ProductPicker onAdd={ref => addQuoteUnits(quote.id, ref)} disabled={busy} onBusy={setBusy} onDone={setResult} />}
      <ul className="divide-y divide-border mt-3">
        {lines.map(line => <li key={line.id} className="py-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span><span className="font-mono text-muted">{line.unit_code}</span> · {line.description}</span>
            <div className="flex items-center gap-2">
              <span>{rands(line.price_cents)}</span>
              {!closed && <Button type="button" variant="ghost" disabled={busy} onClick={() => { setEditing(line.id); setPrice(line.price_cents); }}>Edit price</Button>}
              {!closed && <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(() => changeQuoteLine(quote.id,line.id,null))}>Remove</Button>}
            </div>
          </div>
          {!closed && editing === line.id && <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
            event.preventDefault();
            if (price !== null && !busy) void run(() => changeQuoteLine(quote.id,line.id,price), () => setEditing(null));
          }}>
            <Field label={`Price for ${line.unit_code}`}><RandInput autoFocus valueCents={price} onChangeCents={setPrice} disabled={busy} /></Field>
            <Button type="submit" variant="secondary" disabled={busy || price === null}>Apply price</Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
          </form>}
        </li>)}
      </ul>
      <p className="mt-2 text-sm font-medium">Total · {rands(total)}</p>
    </Panel>
    <CustomerPicker key={quote.lead?.id ?? "no-customer"} lead={quote.lead} locked={closed} disabled={busy} onDone={setResult}
      onAttach={id => selectQuoteCustomer(quote.id,id)}
      onCreate={input => createQuoteCustomer(quote.id,input)}
      onEdit={(id,input) => editQuoteCustomer(quote.id,id,input)} />
    <Panel title="3. Quote document">
      {closed ? <div className="flex flex-wrap items-center gap-3">
        <a href={`/quotes/${quote.id}/print`} target="_blank" rel="noopener" className="rounded-xl border border-border px-4 py-2.5 text-sm hover:border-white/25">Print</a>
        <a href={`/api/quotes/${quote.id}?download=1`} className="rounded-xl border border-border px-4 py-2.5 text-sm hover:border-white/25">Save as PDF</a>
        {quote.converted_order_id ? <Link href={`/orders/${quote.converted_order_id}`} className="text-sm text-accent">Open order</Link>
          : <Button type="button" loading={busy} onClick={() => void run(() => convertQuote(quote.id))}>Convert to order</Button>}
      </div> : <div className="flex flex-wrap gap-2">
        <Button type="button" loading={busy} disabled={!quote.lead || total <= 0 || editing !== null} onClick={() => void run(() => issueQuote(quote.id))}>Issue quote</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => {
          if (window.confirm("Discard this draft quote?")) void run(() => discardQuote(quote.id), () => router.push("/quotes"));
        }}>Discard draft</Button>
      </div>}
    </Panel>
  </div>;
}
