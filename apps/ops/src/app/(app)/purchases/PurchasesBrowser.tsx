"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { Button, Field, Input, Panel } from "@takemore/ui";
import { randsExact } from "@takemore/core";
import { searchPurchases } from "./actions";
import { PURCHASE_PAGE_SIZE, purchaseDate, type PurchaseMatch } from "@/lib/purchase-types";

export default function PurchasesBrowser({ initial }: { initial: PurchaseMatch[] }) {
  const form = useRef<HTMLFormElement>(null);
  const [rows, setRows] = useState(initial);
  const [offset, setOffset] = useState(0);
  const [filters, setFilters] = useState({ query: "", from: "", to: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(data: FormData, start: number) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await searchPurchases(data, start);
      if (!result.ok) return setError(result.error);
      setRows(result.data);
      setOffset(start);
      setFilters({
        query: String(data.get("query") ?? ""), from: String(data.get("from") ?? ""), to: String(data.get("to") ?? ""),
      });
    } catch {
      setError("Could not read purchases. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function move(start: number) {
    const data = new FormData();
    for (const [name, value] of Object.entries(filters)) data.set(name, value);
    void load(data, start);
  }

  function search(event: FormEvent) {
    event.preventDefault();
    if (form.current) void load(new FormData(form.current), 0);
  }

  return (
    <div className="space-y-4">
      <Panel>
        <form ref={form} onSubmit={search} autoComplete="off" className="grid sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_auto] items-end gap-3">
          <Field label="Search purchases"><Input name="query" maxLength={120} placeholder="Purchase, seller, paper reference or stock code" /></Field>
          <Field label="From"><Input name="from" type="date" /></Field>
          <Field label="To"><Input name="to" type="date" /></Field>
          <Button type="submit" loading={busy}>Search</Button>
        </form>
        {error && <p className="text-sm text-status-sold mt-3" role="alert">{error}</p>}
      </Panel>

      <Panel title="Acquisition and disposal register">
        <form method="post" action="/api/purchases/register" target="_blank" className="flex gap-2 flex-wrap">
          {Object.entries(filters).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
          <Button type="submit" name="format" value="pdf" variant="secondary">Print register</Button>
          <Button type="submit" name="format" value="csv" variant="secondary">Download CSV</Button>
        </form>
        <p className="text-xs text-muted mt-2">Uses the last search and date range.</p>
      </Panel>

      <Panel title="Purchase batches">
        {rows.length === 0 ? <p className="text-sm text-muted">No purchases found.</p> : (
          <ul className="divide-y divide-white/5">
            {rows.map(row => (
              <li key={row.id}>
                <Link href={`/purchases/${row.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:text-accent">
                  <div className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
                    <p className="text-sm font-medium">{row.purchase_number} <span className="ml-2 font-light">{row.seller_name}</span></p>
                    <p className="text-xs text-muted">{purchaseDate(row.purchased_at)}{row.paper_reference && ` · Paper ${row.paper_reference}`}</p>
                  </div>
                  <div className="text-right text-sm">
                    <p>{randsExact(row.price_cents)}</p>
                    <p className="text-xs text-muted">
                      {row.is_void ? "Voided" : row.balance_cents ? `Balance ${randsExact(row.balance_cents)}` : "Paid"}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {(offset > 0 || rows.length === PURCHASE_PAGE_SIZE) && (
          <div className="mt-3 flex gap-2">
            <Button type="button" variant="secondary" disabled={busy || offset === 0}
              onClick={() => move(Math.max(0, offset - PURCHASE_PAGE_SIZE))}>Previous</Button>
            <Button type="button" variant="secondary" disabled={busy || rows.length < PURCHASE_PAGE_SIZE}
              onClick={() => move(offset + PURCHASE_PAGE_SIZE)}>Next</Button>
          </div>
        )}
      </Panel>
    </div>
  );
}
