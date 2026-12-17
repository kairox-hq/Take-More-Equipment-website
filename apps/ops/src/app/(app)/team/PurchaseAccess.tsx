"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Panel } from "@takemore/ui";
import { setPurchaseAccess } from "./actions";

export default function PurchaseAccess({ members, allowed, unavailable }: {
  members: { user_id: string; full_name: string }[];
  allowed: string[];
  unavailable: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function change(id: string, allow: boolean) {
    setBusy(id);
    setError("");
    try {
      const result = await setPurchaseAccess(id, allow);
      if (!result.ok) setError(result.error);
      else router.refresh();
    } catch {
      setError("Could not reach OPS. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Panel title="Purchases access" subtitle="Access includes private seller records and documents.">
      {unavailable ? <p className="text-sm text-muted">Permissions could not be loaded.</p> : (
        <ul className="divide-y divide-white/5">
          {members.map(member => {
            const hasAccess = allowed.includes(member.user_id);
            return (
              <li key={member.user_id} className="flex justify-between items-center gap-2 py-2">
                <span className="text-sm">{member.full_name}</span>
                <Button type="button" variant="secondary" disabled={busy !== null}
                  loading={busy === member.user_id} onClick={() => change(member.user_id, !hasAccess)}>
                  {hasAccess ? "Revoke access" : "Grant access"}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {!members.length && !unavailable && <p className="text-sm text-muted">Purchases is available to owners.</p>}
      {error && <p role="alert" className="text-sm text-status-sold mt-2">{error}</p>}
    </Panel>
  );
}
