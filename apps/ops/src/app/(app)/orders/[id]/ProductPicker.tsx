"use client";

import { useCallback, useRef, useState } from "react";
import { createBrowserClient } from "@takemore/db";
import { normaliseItemCode, randsExact as rands } from "@takemore/core";
import { useLiveSearch } from "@/lib/useLiveSearch";
import { Button, Field, Select } from "@takemore/ui";

type Sellable = {
  id: string;
  sku: string;
  title: string;
  list_price_cents: number | null;
  available_quantity: number;
  on_order: string | null;
};

type StockRef = { code?: string; itemId?: string; quantity: number };
type Result = { ok: true; notice?: string } | { ok: false; error: string };
const unitPattern = /^(.+)\.([1-9]\d*)$/;

export default function ProductPicker({ orderId, onAdd, disabled, onBusy, onDone }: {
  orderId?: string;
  onAdd: (ref: StockRef) => Promise<Result>;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onDone: (result: { ok: boolean; message?: string }) => void;
}) {
  const [query, setQuery] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [busy, setBusy] = useState(false);
  const [unitChoices, setUnitChoices] = useState<{ itemId: string; codes: string[] } | null>(null);
  const [unitCode, setUnitCode] = useState("");
  const submitting = useRef(false);
  const fetcher = useCallback(async (term: string): Promise<Sellable[]> => {
    const client = createBrowserClient();
    const numbered = term.trim().match(unitPattern);
    const listing = numbered ? normaliseItemCode(numbered[1]) : null;
    const search = client.rpc("search_sellable_items", { p_query: listing ?? term, p_limit: 8, p_order_id: orderId });
    if (!listing || !numbered) {
      const { data, error } = await search;
      if (error) throw error;
      return data ?? [];
    }
    const [matches, unit] = await Promise.all([
      search,
      client.from("item_units").select("id").eq("code", `${listing}.${numbered[2]}`)
        .is("retired_at", null).is("current_order_line_id", null)
        .not("status", "in", "(reserved,sold,handed_over)").maybeSingle(),
    ]);
    if (matches.error || unit.error) throw matches.error ?? unit.error;
    return (matches.data ?? []).filter(hit => hit.sku === listing)
      .map(hit => ({ ...hit, available_quantity: unit.data ? 1 : 0 }));
  }, [orderId]);
  const { hits, loading, tooShort, failed } = useLiveSearch<Sellable>(query, fetcher);
  const unitMatch = query.trim().match(unitPattern);
  const listingCode = normaliseItemCode(unitMatch?.[1] ?? query);
  const typedCode = listingCode ? unitMatch ? `${listingCode}.${unitMatch[2]}` : listingCode : null;
  const specificUnit = Boolean(unitMatch && listingCode);
  const count = specificUnit ? 1 : Number(quantity);
  const validQuantity = Number.isInteger(count) && count > 0 && count <= 10000;

  const add = async (ref: Omit<StockRef, "quantity">, amount = count) => {
    if (submitting.current || disabled || !Number.isInteger(amount) || amount < 1 || amount > 10000) return;
    submitting.current = true; setBusy(true); onBusy(true);
    try {
      const result = await onAdd({ ...ref, quantity: amount });
      if (result.ok) { setQuery(""); setQuantity("1"); setUnitChoices(null); setUnitCode(""); }
      onDone(result.ok ? { ok: true, message: result.notice } : { ok: false, message: result.error });
    } catch {
      onDone({ ok: false, message: "Could not confirm the change. Refresh before trying again." });
    } finally {
      submitting.current = false; setBusy(false); onBusy(false);
    }
  };

  const findUnits = async (itemId: string) => {
    setUnitChoices(null);
    setUnitCode("");
    setBusy(true);
    try {
      const { data, error } = await createBrowserClient().from("item_units").select("code")
        .eq("item_id", itemId).is("retired_at", null).is("current_order_line_id", null)
        .not("status", "in", "(reserved,sold,handed_over)").order("unit_number").limit(100);
      if (error) throw error;
      setUnitChoices({ itemId, codes: data.map(unit => unit.code) });
    } catch {
      onDone({ ok: false, message: "Unit numbers could not load. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-end gap-2">
        <label className="min-w-0 flex-1 text-xs text-muted space-y-1.5">
          <span>Product or unit code</span>
          <input value={query} onChange={e => { setQuery(e.target.value); setUnitChoices(null); }} disabled={disabled || busy}
            onKeyDown={e => { if (e.key === "Enter" && typedCode && !disabled && !busy && validQuantity) { e.preventDefault(); void add({ code: typedCode }); } }}
            placeholder="A042, A042.1, or a name" autoComplete="off"
            className="block w-full bg-background border border-border rounded-xl px-3 py-2.5 text-sm text-white focus:border-accent focus:outline-none disabled:opacity-50" />
        </label>
        <label className="w-20 shrink-0 text-xs text-muted space-y-1.5">
          <span>Quantity</span>
          <input type="number" min={1} max={specificUnit ? 1 : 10000} step={1} inputMode="numeric" value={specificUnit ? "1" : quantity}
            onChange={e => setQuantity(e.target.value)} disabled={disabled || busy || specificUnit}
            className="block w-full bg-background border border-border rounded-xl px-3 py-2.5 text-sm text-white focus:border-accent focus:outline-none disabled:opacity-50" />
        </label>
      </div>
      {!validQuantity ? <p role="alert" className="text-xs text-status-sold">Enter a whole quantity, 1 or more.</p>
        : typedCode ? <p className="text-[11px] text-muted">Press Enter to add {count} unit{count === 1 ? "" : "s"} of {typedCode}.</p> : null}
      {failed ? <p role="alert" className="text-xs text-status-sold">Stock could not load. Check your connection and search again.</p>
        : tooShort ? <p className="text-[11px] text-muted">Search for a listing, choose the quantity, then add it. Each unit gets its own number.</p>
        : loading ? <p className="text-[11px] text-muted" role="status">Checking stock…</p>
        : hits.length === 0 ? <p className="text-[11px] text-muted">Nothing available matches that.</p>
        : <ul className="space-y-1.5">{hits.map(hit => {
          const available = hit.available_quantity;
          const enough = validQuantity && count <= available;
          return <li key={hit.id}>
            <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={disabled || busy || !enough}
              onClick={() => void add(specificUnit && typedCode ? { code: typedCode } : { itemId: hit.id })}
              className="flex-1 min-w-48 text-left bg-background border border-border rounded-xl px-3 py-2.5 hover:border-white/25 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-3">
              <span className="font-mono text-[11px] text-white/60 shrink-0">{hit.sku}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-white/90 truncate">{hit.title}</span>
                <span className="block text-[11px] text-muted">{available} available{!available && hit.on_order ? ` · Held on ${hit.on_order}` : ""}{hit.list_price_cents ? ` · ${rands(hit.list_price_cents)} each` : " · No price"}</span>
              </span>
              <span className="text-xs text-accent shrink-0">{enough ? `Add ${count}` : "Unavailable"}</span>
            </button>
            {!specificUnit && available > 1 && <Button type="button" variant="ghost" disabled={disabled || busy}
              onClick={() => void findUnits(hit.id)}>Choose unit</Button>}
            </div>
            {unitChoices?.itemId === hit.id && <div className="mt-2 flex flex-wrap items-end gap-2">
              <Field label="Available unit">
                <Select value={unitCode} onChange={event => setUnitCode(event.target.value)} disabled={disabled || busy}>
                  <option value="">{unitChoices.codes.length ? "Select a unit" : "No available units"}</option>
                  {unitChoices.codes.map(code => <option key={code} value={code}>{code}</option>)}
                </Select>
              </Field>
              <Button type="button" variant="secondary" disabled={disabled || busy || !unitCode}
                onClick={() => void add({ code: unitCode }, 1)}>Add unit</Button>
              {available > unitChoices.codes.length && <p className="w-full text-xs text-muted">Type the full code to find another unit.</p>}
            </div>}
          </li>;
        })}</ul>}
    </div>
  );
}
