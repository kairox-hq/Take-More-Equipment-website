"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Field, Input, RandInput } from "@takemore/ui";
import { centsToRands, randsExact as rands, randsToCents } from "@takemore/core";
import type { OrderLineRow } from "@/lib/orders";
import { correctOrderPrices } from "../actions";

export default function UnitPriceEditor({ line, disabled, save }: {
  line: OrderLineRow;
  disabled: boolean;
  save: (cents: number | null) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [cents, setCents] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const apply = async (value: number | null) => {
    setSaving(true);
    try {
      if (await save(value)) setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  if (!editing) return <Button type="button" variant="ghost" className="px-0 py-1 text-xs" disabled={disabled}
    onClick={() => { setCents(line.agreed_price_cents ?? line.list_price_cents); setEditing(true); }}>
    {line.agreed_price_cents === null ? "Set selling price" : `Edit selling price · ${rands(line.agreed_price_cents)}`}
  </Button>;

  return <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event => {
    event.preventDefault();
    if (!disabled && !saving && cents !== null) void apply(cents);
  }}>
    <Field label={`Selling price for ${line.unit_code}`}>
      <RandInput valueCents={cents} onChangeCents={setCents} disabled={disabled || saving} autoFocus />
    </Field>
    <Button type="submit" variant="secondary" disabled={disabled || cents === null} loading={saving}>Apply price</Button>
    {line.agreed_price_cents !== null && <Button type="button" variant="ghost" disabled={disabled || saving}
      onClick={() => void apply(null)}>Use asking price</Button>}
    <Button type="button" variant="ghost" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
  </form>;
}

function parsePrice(text: string) {
  const amount = text.trim().replace(",", ".");
  return /^\d{1,8}(\.\d{1,2})?$/.test(amount) ? randsToCents(Number(amount)) : null;
}

export function PriceCorrectionDialog({ orderId, lines, prices, allocated, focusIndex, total, received, onDismiss, onSaved }: {
  orderId: string;
  lines: OrderLineRow[];
  prices: number[];
  allocated: boolean;
  focusIndex: number;
  total: number;
  received: number;
  onDismiss: () => void;
  onSaved: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState(() => prices.map(price => centsToRands(price).toFixed(2)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    const input = modal.querySelectorAll("input")[focusIndex];
    input?.focus();
    input?.select();
    return () => modal.close();
  }, [focusIndex]);

  const cents = values.map(parsePrice);
  const charges = total - prices.reduce((sum, price) => sum + price, 0);
  const changes: Record<string, { before: number; cents: number }> = {};
  let revised = total;
  cents.forEach((price, i) => {
    if (price !== null && price !== prices[i]) {
      changes[lines[i].id] = { before: prices[i], cents: price };
      revised += price - prices[i];
    }
  });
  const balance = revised - received;
  const invalid = cents.includes(null) ? "Enter prices in rands with up to two decimal places."
    : !cents.some(price => price !== null && price > 0) ? "The product total must be above zero."
    : balance < 0 ? "The order total cannot be less than the payments received." : null;
  const canSave = !invalid && !saving && Object.keys(changes).length > 0;
  const submit = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const result = await correctOrderPrices(orderId, changes, total, received);
      if (result.ok) onSaved(result.notice ?? "Selling prices saved. The balance has been updated.");
      else setError(result.error);
    } catch {
      setError("Could not confirm the new prices. Refresh the order before trying again.");
    } finally {
      setSaving(false);
    }
  };

  return <dialog ref={dialog} aria-labelledby="price-title" onCancel={event => {
    event.preventDefault();
    if (!saving) onDismiss();
  }} className="!m-auto w-[min(34rem,94vw)] max-w-none rounded-2xl bg-card text-white border border-border backdrop:bg-black/70">
    <form className="flex max-h-[90dvh] flex-col" onSubmit={event => { event.preventDefault(); void submit(); }}
      onKeyDown={event => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          const inputs = Array.from(event.currentTarget.querySelectorAll("input"));
          const next = inputs[inputs.indexOf(event.target) + 1];
          if (next) { next.focus(); next.select(); }
          else event.currentTarget.querySelector<HTMLButtonElement>('[type="submit"]')?.focus();
        }
      }}>
      <header className="px-5 py-4 border-b border-border">
        <h2 id="price-title" className="text-base font-medium">Correct selling prices</h2>
        <p className="mt-1 text-xs text-muted">
          {allocated ? "The agreed total is split in proportion to asking prices. " : ""}
          Edit one or more prices. Payments and due dates stay the same.
        </p>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-5 divide-y divide-white/10">
        {lines.map((line, i) => {
          const update = (text: string) => {
            setValues(current => current.map((value, j) => j === i ? text : value));
            setError(null);
          };
          return <div key={line.id} className="grid grid-cols-[1fr_minmax(7rem,32%)] items-center gap-3 py-3">
            <div className="min-w-0">
              <p className="text-sm leading-snug break-words">{line.item?.title ?? "Machine"}</p>
              <p className="text-xs text-muted mt-1">{line.unit_code} · {allocated ? "Share" : "Current"} {rands(prices[i])}</p>
              {cents[i] !== line.list_price_cents && <button type="button" disabled={saving}
                className="text-xs text-accent" onClick={() => update(centsToRands(line.list_price_cents).toFixed(2))}>
                Use asking price · {rands(line.list_price_cents)}
              </button>}
            </div>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted pointer-events-none">R</span>
              <Input inputMode="decimal" aria-label={`Selling price for ${line.unit_code}`} aria-invalid={cents[i] === null}
                className="pl-7 tabular-nums aria-invalid:border-status-sold" value={values[i]}
                onChange={event => update(event.target.value)} disabled={saving} />
            </div>
          </div>;
        })}
      </div>
      <footer className="border-t border-border px-5 py-4 space-y-3">
        <dl aria-live="polite" className="space-y-1 text-sm tabular-nums">
          {charges > 0 && <div className="flex justify-between text-xs text-muted"><dt>Included charges</dt><dd>{rands(charges)}</dd></div>}
          <div className="flex justify-between"><dt>New order total</dt><dd>{cents.includes(null) ? "—" : rands(revised)}</dd></div>
          <div className="flex justify-between"><dt>Already paid</dt><dd>{rands(received)}</dd></div>
          <div className="flex justify-between font-medium text-accent"><dt>New balance</dt><dd>{invalid ? "—" : rands(balance)}</dd></div>
        </dl>
        {(invalid || error) && <p className="text-xs text-status-sold" role="alert">{invalid ?? error}</p>}
        {!invalid && balance === 0 && <p role="status" className="text-xs text-accent">
          Saving will mark this order paid and its units sold. No new payment will be recorded.
        </p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={saving} onClick={onDismiss}>Cancel</Button>
          <Button type="submit" loading={saving} disabled={!canSave}>
            {!invalid && balance === 0 ? "Save & mark paid" : "Save prices"}
          </Button>
        </div>
      </footer>
    </form>
  </dialog>;
}
