"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@takemore/ui";

export default function ConsignmentForm({ action, label, children, reset = true, confirm }: {
  action: (data: FormData, requestId: string) => Promise<{ ok: true; href?: string } | { ok: false; error: string }>;
  label: string;
  children?: React.ReactNode;
  reset?: boolean;
  confirm?: string;
}) {
  const router = useRouter();
  const request = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  return <form className="space-y-3" onSubmit={async event => {
    event.preventDefault();
    if (saving || (confirm && !window.confirm(confirm))) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    request.current ??= crypto.randomUUID();
    setSaving(true);
    try {
      const result = await action(data,request.current);
      if (!result.ok) {
        setResult({ ok: false, text: result.error });
        return;
      }
      request.current = null;
      if (reset) form.reset();
      setResult({ ok: true, text: "Saved" });
      if (result.href) router.push(result.href);
    } catch {
      setResult({ ok: false, text: "Could not confirm the save. Refresh and check the entry before recording it again." });
    } finally {
      setSaving(false);
    }
  }}>
    <fieldset disabled={saving} className="space-y-3 min-w-0">{children}</fieldset>
    <div className="flex flex-wrap items-center gap-2">
      <Button type="submit" variant="secondary" loading={saving}>{label}</Button>
      {result && <span role={result.ok ? "status" : "alert"} className={result.ok ? "text-xs text-accent" : "text-xs text-status-sold"}>{result.text}</span>}
    </div>
  </form>;
}
