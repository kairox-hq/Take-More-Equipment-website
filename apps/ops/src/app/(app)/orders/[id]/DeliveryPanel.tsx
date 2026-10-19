"use client";

import { useEffect, useState } from "react";
import { Button, Field, Input, Panel, RandInput } from "@takemore/ui";
import { DELIVERY_RULE_LABEL, deliveryFeeCents, rands } from "@takemore/core";
import { setDelivery } from "../actions";
import AddressAutocomplete from "./AddressAutocomplete";
import type { OrderDetail } from "@/lib/orders";

const readKm = (raw: string): number | null => {
  const text = raw.trim().replace(/,/g, ".");
  return text === "" ? null : Math.round(Number(text) * 10) / 10;
};

export default function DeliveryPanel({ order, locked, busy = false, onDirty, onDone }: {
  order: OrderDetail; locked: boolean; busy?: boolean;
  onDirty: (dirty: boolean) => void;
  onDone: (result: { ok: boolean; message?: string }) => void;
}) {
  const [on, setOn] = useState(order.delivery);
  const [mode, setMode] = useState<"distance" | "manual">(order.delivery_fee_mode);
  const [address, setAddress] = useState(order.delivery_address ?? "");
  const [km, setKm] = useState(order.delivery_km?.toString() ?? "");
  const [manualCents, setManualCents] = useState<number | null>(order.delivery_fee_mode === "manual" ? order.delivery_fee_cents : null);
  const [source, setSource] = useState<"google" | "manual">(order.delivery_km_source === "google" ? "google" : "manual");
  const [looking, setLooking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lookupNote, setLookupNote] = useState<string | null>(null);
  const kmNumber = readKm(km);
  const kmProblem = kmNumber === null ? "Enter the distance." : !Number.isFinite(kmNumber) || kmNumber < 0 ? "Enter a distance of 0 km or more." : null;
  const fee = mode === "manual" ? manualCents ?? 0 : kmNumber !== null && !kmProblem ? deliveryFeeCents(kmNumber) : 0;
  const invalid = on && (!address.trim() || (mode === "distance" ? Boolean(kmProblem) : manualCents === null));
  const dirty = on !== order.delivery || (on && (mode !== order.delivery_fee_mode || address !== (order.delivery_address ?? "") ||
    (mode === "manual" ? manualCents !== order.delivery_fee_cents : kmNumber !== order.delivery_km || source !== (order.delivery_km_source ?? "manual"))));
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const lookUp = async () => {
    setLooking(true); setLookupNote(null);
    try {
      const response = await fetch("/api/distance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address }) });
      const data = await response.json() as { km?: number | null };
      if (typeof data.km === "number" && Number.isFinite(data.km)) { setKm(String(data.km)); setSource("google"); }
      else setLookupNote("Distance lookup is unavailable. Type the kilometres.");
    } catch { setLookupNote("Distance lookup is unavailable. Type the kilometres."); }
    finally { setLooking(false); }
  };
  const save = async () => {
    if (invalid) return;
    setSaving(true);
    try {
      const result = await setDelivery(order.id, { delivery: on, address, mode, manualCents,
        km: on && mode === "distance" ? kmNumber : null, source: mode === "distance" ? source : null });
      onDone(result.ok ? { ok: true } : { ok: false, message: result.error });
    } catch { onDone({ ok: false, message: "Could not save delivery. Please try again." }); }
    finally { setSaving(false); }
  };
  if (locked) return <Panel title="Delivery">{order.delivery ? <div className="space-y-1">
    <p className="text-sm">{order.delivery_address}</p>
    <p className="text-xs text-muted">{order.delivery_fee_mode === "manual" ? "Manual charge" : `${order.delivery_km} km`} · {rands(order.delivery_fee_cents)}</p>
  </div> : <p className="text-sm text-muted">Collected from the warehouse.</p>}</Panel>;

  return <Panel title="Delivery">
    <fieldset disabled={busy || saving} className="space-y-3">
      <div className="flex flex-wrap gap-2">{[{ value: false, label: "They collect" }, { value: true, label: "We deliver" }].map(o =>
        <button type="button" key={String(o.value)} aria-pressed={on === o.value} onClick={() => setOn(o.value)}
          className={`px-3 py-1.5 rounded-full text-xs border ${on === o.value ? "border-accent text-accent" : "border-border text-muted"}`}>{o.label}</button>)}</div>
      {on && <>
        <AddressAutocomplete value={address} onChange={setAddress} />
        <div role="group" aria-label="Delivery pricing" className="flex flex-wrap gap-2">{[
          { value: "distance" as const, label: "Distance calculator" }, { value: "manual" as const, label: "Manual amount" },
        ].map(o => <button type="button" key={o.value} aria-pressed={mode === o.value} onClick={() => setMode(o.value)}
          className={`px-3 py-1.5 rounded-full text-xs border ${mode === o.value ? "border-accent text-accent" : "border-border text-muted"}`}>{o.label}</button>)}</div>
        {mode === "manual" ? <Field label="Delivery amount" hint="Replaces the calculator fee">
          <RandInput aria-label="Delivery amount" valueCents={manualCents} onChangeCents={setManualCents} placeholder="650" />
        </Field> : <>
          <p className="text-xs text-muted">{DELIVERY_RULE_LABEL}.</p>
          <div className="flex items-end gap-3"><Field label="Distance" error={kmProblem} hint={source === "google" ? "measured" : "entered by hand"}>
            <Input aria-label="Distance" value={km} onChange={e => { setKm(e.target.value); setSource("manual"); }} inputMode="decimal" placeholder="km" />
          </Field><Button variant="secondary" loading={looking} disabled={address.trim().length < 4} onClick={lookUp}>Get distance</Button></div>
          {lookupNote && <p className="text-xs text-muted">{lookupNote}</p>}
        </>}
        <div className="flex justify-between border-t border-white/5 pt-3 text-sm"><span className="text-muted">Delivery fee</span><span>{rands(fee)}</span></div>
      </>}
      <Button loading={saving} disabled={busy || looking || invalid} onClick={save}>Save delivery</Button>
      {dirty && <p className="text-xs text-muted">Save delivery before recording payment or issuing an invoice.</p>}
    </fieldset>
  </Panel>;
}
