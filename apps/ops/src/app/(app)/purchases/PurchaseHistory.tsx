import type { PurchaseAudit } from "@/lib/purchase-types";
import { purchaseDate } from "@/lib/purchase-types";

const labels: Record<string, string> = {
  purchase_sellers: "Seller",
  purchases: "Purchase",
  purchase_lines: "Item",
  purchase_units: "Unit",
  purchase_payments: "Payment",
  purchase_documents: "Document",
  purchase_forms: "PDF",
};
const actions: Record<string, string> = {
  insert: "added",
  update: "updated",
  delete: "removed",
  form_download: "Purchase form downloaded",
  document_download: "Document downloaded",
  register_download: "Register exported",
};

function visibleState(state: PurchaseAudit["after_state"]) {
  if (!state || typeof state !== "object" || Array.isArray(state)) return {};
  const { visit_details, ...fields } = state;
  return visit_details && typeof visit_details === "object" && !Array.isArray(visit_details)
    ? { ...fields, ...visit_details }
    : fields;
}

export default function PurchaseHistory({ entries }: { entries: PurchaseAudit[] }) {
  if (!entries.length) return <p className="text-sm text-muted">No changes recorded.</p>;
  return (
    <ul className="divide-y divide-white/5">
      {entries.map(entry => {
        const before = visibleState(entry.before_state);
        const after = visibleState(entry.after_state);
        const changed = entry.before_state && entry.after_state ? Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).filter(key =>
          !["updated_at", "seller_snapshot", "document_key", "object_key", "snapshot", "id", "purchase_id", "seller_id", "staff_id",
            "number", "balance_cents", "total_cost_cents", "separate_costs_cents"].includes(key) &&
          before[key] !== after[key] && (["string", "number", "boolean", "undefined"].includes(typeof after[key]) || after[key] === null)
        ) : [];
        const title = entry.entity === "download"
          ? actions[entry.action]
          : `${labels[entry.entity] ?? "Record"} ${actions[entry.action] ?? entry.action}`;
        return (
          <li key={entry.id} className="py-2 text-sm">
            <p>{title}</p>
            <p className="text-xs text-muted">{purchaseDate(entry.happened_at)} · {entry.actor_name ?? "System"}</p>
            {changed.length > 0 && (
              <details className="mt-1 text-xs text-muted">
                <summary className="cursor-pointer">View changes</summary>
                <dl className="space-y-1 mt-1">
                  {changed.map(key => (
                    <div key={key} className="break-words">
                      <dt className="inline capitalize">{key.replace(/_cents$/, " (cents)").replaceAll("_", " ")} </dt>
                      <dd className="inline">{String(before?.[key] ?? "—")} → {String(after?.[key] ?? "—")}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}
