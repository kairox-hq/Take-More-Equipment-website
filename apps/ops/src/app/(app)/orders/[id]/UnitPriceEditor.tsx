"use client";

import { useState } from "react";
import { Button, Field, RandInput } from "@takemore/ui";
import { randsExact as rands } from "@takemore/core";
import type { OrderLineRow } from "@/lib/orders";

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
