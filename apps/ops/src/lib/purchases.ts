import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { createAdminClient } from "@takemore/db/admin";
import { currentStaff, supabase } from "@/lib/supabase";
import {
  EVIDENCE_BACKUP, EVIDENCE_BUCKET, PURCHASE_PAGE_SIZE,
  type PurchaseDocument, type PurchaseFilters, type RegisterUnit,
} from "@/lib/purchase-types";

export const hasPurchaseAccess = cache(async () => {
  const client = await supabase();
  const { data } = await client.rpc("can_access_purchases");
  return data === true;
});

export const purchaseClient = cache(async () => {
  if (!(await currentStaff()) || !(await hasPurchaseAccess())) return null;
  return supabase();
});

export type PurchaseClient = NonNullable<Awaited<ReturnType<typeof purchaseClient>>>;

export async function requirePurchases() {
  const client = await purchaseClient();
  if (!client) notFound();
  return client;
}

export async function listPurchases(client: PurchaseClient, filters: PurchaseFilters, offset = 0, limit = PURCHASE_PAGE_SIZE) {
  const { data, error } = await client.rpc("find_purchases", {
    p_query: filters.query, p_offset: offset, p_limit: limit,
    ...(filters.from ? { p_from: filters.from } : {}),
    ...(filters.to ? { p_to: filters.to } : {}),
  });
  if (error) throw new Error("Could not read purchases.");
  return data ?? [];
}

async function purchaseUnits(client: PurchaseClient, id: string) {
  const units: RegisterUnit[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.from("purchase_unit_register").select("*").eq("purchase_id", id)
      .order("unit_code").order("line_id").order("unit_id").range(offset, offset + 999);
    if (error) throw new Error("Could not read the purchase units.");
    units.push(...data);
    if (data.length < 1000) return units;
  }
}

export async function purchaseDetail(client: PurchaseClient, id: string) {
  const [{ data: batch, error }, lines, units, payments, documents, forms, history, people, latest] = await Promise.all([
    client.from("purchases").select("*").eq("id", id).maybeSingle(),
    client.from("purchase_lines").select("*").eq("purchase_id", id).order("form_line_number"),
    purchaseUnits(client, id),
    client.from("purchase_payments").select("*").eq("purchase_id", id).order("paid_at").order("id"),
    client.from("purchase_documents").select("*").eq("purchase_id", id).order("created_at"),
    client.from("purchase_forms").select("id, revision, issued_at").eq("purchase_id", id).order("revision", { ascending: false }),
    client.from("purchase_audit").select("*").eq("purchase_id", id).order("happened_at", { ascending: false }).limit(75),
    client.from("staff_profiles").select("user_id, full_name, active").not("approved_at", "is", null).order("full_name"),
    client.from("purchase_forms").select("snapshot").eq("purchase_id", id).order("revision", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (error || [lines, payments, documents, forms, history, people, latest].some(result => result.error)) {
    throw new Error("Could not read the purchase.");
  }
  if (!batch) return null;
  return {
    batch,
    lines: lines.data ?? [],
    units,
    payments: payments.data ?? [],
    documents: documents.data ?? [],
    forms: forms.data ?? [],
    latest: latest.data?.snapshot,
    history: history.data ?? [],
    staff: people.data ?? [],
  };
}

export async function evidenceStream(document: PurchaseDocument, bucket: string) {
  const { data } = await createAdminClient().storage.from(bucket)
    .download(document.object_key, {}, { cache: "no-store" }).asStream();
  return data ?? null;
}

export async function readEvidence(document: PurchaseDocument) {
  return (await evidenceStream(document, EVIDENCE_BUCKET)) ?? evidenceStream(document, EVIDENCE_BACKUP);
}

export function validPurchaseFilters(query: string, from: string, to: string): PurchaseFilters | null {
  const date = /^\d{4}-\d{2}-\d{2}$/;
  const valid = (value: string) => !value || (
    date.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
  );
  if (!valid(from) || !valid(to) || (from && to && from > to)) return null;
  return { query: query.trim().slice(0, 120), from: from || null, to: to || null };
}

export function uuid(value: string) {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export const purchasePrivateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

export function purchaseFileName(name: string, mode: "inline" | "attachment" = "attachment") {
  const safe = name.replace(/[\u0000-\u001f\u007f/\\]/g, "_").slice(0, 180);
  const ascii = safe.replace(/[^a-zA-Z0-9 ._-]/g, "_");
  return `${mode}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe.toWellFormed()).replace(/['()*]/g, char => "%" + char.charCodeAt(0).toString(16))}`;
}
