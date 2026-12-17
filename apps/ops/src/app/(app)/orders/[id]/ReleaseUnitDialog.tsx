"use client";

import { useEffect, useRef, useState } from "react";
import { randsExact as rands } from "@takemore/core";
import { Button } from "@takemore/ui";
import type { OrderLineRow } from "@/lib/orders";
import { releaseSaleUnit, type OrderReleasePreview } from "../actions";

export default function ReleaseUnitDialog({
  orderId, line, preview, charges, confirmed, protectLast, onDismiss, onSaved,
}: {
  orderId: string;
  line: OrderLineRow;
  preview: OrderReleasePreview;
  charges: number;
  confirmed: boolean;
  protectLast: boolean;
  onDismiss: () => void;
  onSaved: (message?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  const revised = preview.total - preview.price;
  const balance = revised - preview.received;
  const blocked = protectLast && preview.lineCount === 1
    ? "Cancel the order to release its last unit and keep the agreement and payment history."
    : balance < 0 ? "The new total would be below the payments already received."
    : confirmed && revised <= charges ? "The remaining products on a confirmed agreement must have a positive total."
    : null;
  const willClose = confirmed && balance === 0;

  const release = async () => {
    if (blocked || saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await releaseSaleUnit(orderId, line.id, preview);
      if (result.ok) onSaved(result.notice);
      else setError(result.error);
    } catch {
      setError("Could not confirm the release. Refresh the order before trying again.");
    } finally {
      setSaving(false);
    }
  };

  return <dialog ref={dialog} aria-labelledby="release-title" onCancel={event => {
    event.preventDefault();
    if (!saving) onDismiss();
  }} className="!m-auto w-[min(28rem,94vw)] max-w-none rounded-2xl bg-card text-white border border-border backdrop:bg-black/70">
    <form className="p-5 space-y-4" onSubmit={event => { event.preventDefault(); void release(); }}>
      <header>
        <h2 id="release-title" className="text-base font-medium">Release {line.unit_code}?</h2>
        <p className="mt-1 text-xs text-muted">{line.item?.title ?? "This unit"} will return to stock.</p>
      </header>
      <dl className="space-y-1.5 text-sm tabular-nums">
        <div className="flex justify-between"><dt>Amount removed</dt><dd>{rands(preview.price)}</dd></div>
        <div className="flex justify-between"><dt>New order total</dt><dd>{rands(revised)}</dd></div>
        <div className="flex justify-between"><dt>Already paid</dt><dd>{rands(preview.received)}</dd></div>
        {balance >= 0 && <div className="flex justify-between font-medium text-accent"><dt>New balance</dt><dd>{rands(balance)}</dd></div>}
      </dl>
      {(blocked || error) && <p role="alert" className="text-xs text-status-sold">{blocked ?? error}</p>}
      {!blocked && willClose && <p className="text-xs text-muted">The recorded payments cover the new total. The remaining items will be marked sold.</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={saving} onClick={onDismiss} autoFocus>Keep item</Button>
        <Button type="submit" variant="danger" disabled={Boolean(blocked)} loading={saving}>
          {willClose && !blocked ? "Release & mark paid" : "Release item"}
        </Button>
      </div>
    </form>
  </dialog>;
}
