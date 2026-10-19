"use client";

import { useEffect, useState } from "react";
import { Button, Field, Input, Panel, Select } from "@takemore/ui";
import { SALES_CHANNELS, SALES_CHANNEL_LABELS } from "@takemore/core";
import type { OrderDetail } from "@/lib/orders";
import { setSalesChannel } from "../actions";

export default function SalesChannelPanel({ order, busy, onDirty, onDone }: {
  order: OrderDetail; busy: boolean; onDirty: (dirty: boolean) => void;
  onDone: (result: { ok: boolean; message?: string }) => void;
}) {
  const [channel, setChannel] = useState(order.sales_channel ?? "");
  const [reference, setReference] = useState(order.sales_channel_reference ?? "");
  const [saving, setSaving] = useState(false);
  const dirty = channel !== (order.sales_channel ?? "") || reference !== (order.sales_channel_reference ?? "");
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const locked = order.status !== "draft";
  return <Panel title="Sales channel" subtitle="Where this sale came from.">
    {locked ? <p className="text-sm">{order.sales_channel ? SALES_CHANNEL_LABELS[order.sales_channel] : "Unrecorded"}
      {order.sales_channel_reference && <span className="text-muted"> · {order.sales_channel_reference}</span>}</p> :
      <div className="space-y-3">
        <Field label="Sales channel"><Select aria-label="Sales channel" value={channel} disabled={busy || saving}
          onChange={e => { setChannel(e.target.value); setReference(""); }}>
          <option value="">Choose…</option>
          {SALES_CHANNELS.map(c => <option key={c} value={c}>{SALES_CHANNEL_LABELS[c]}</option>)}
        </Select></Field>
        {(channel === "bobshop" || channel === "gumtree") && <Field label="Platform order number / reference" hint="optional">
          <Input aria-label="Platform order number / reference" value={reference} maxLength={100} disabled={busy || saving} onChange={e => setReference(e.target.value)} />
        </Field>}
        {dirty && <Button disabled={busy || !channel} loading={saving} onClick={async () => {
          setSaving(true);
          try {
            const result = await setSalesChannel(order.id, channel, reference);
            onDone(result.ok ? { ok: true } : { ok: false, message: result.error });
          } catch { onDone({ ok: false, message: "Could not save the sales channel. Please try again." }); }
          finally { setSaving(false); }
        }}>Save sales channel</Button>}
      </div>}
  </Panel>;
}
