"use client";

import { useState } from "react";
import { Button, Field, Panel, Textarea } from "@takemore/ui";

export default function PrivateNotes({ value, save }: {
  value: string | null;
  save: (notes: string) => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const [notes, setNotes] = useState(value ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);

  return <Panel>
    <form className="space-y-2" onSubmit={async event => {
      event.preventDefault();
      setBusy(true);
      try {
        const result = await save(notes);
        setFailed(!result.ok);
        setMessage(result.ok ? "Saved" : result.error);
      } catch {
        setFailed(true);
        setMessage("Could not confirm the save. Refresh and try again.");
      } finally {
        setBusy(false);
      }
    }}>
      <Field label="Private notes" hint="Visible only to staff in Ops.">
        <Textarea value={notes} maxLength={4000} rows={3} disabled={busy} onChange={event => {
          setNotes(event.target.value);
          setMessage("");
        }} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" loading={busy} disabled={notes.trim() === (value ?? "")}>Save private notes</Button>
        {message && <span role={failed ? "alert" : "status"} className={failed ? "text-xs text-status-sold" : "text-xs text-accent"}>{message}</span>}
      </div>
    </form>
  </Panel>;
}
