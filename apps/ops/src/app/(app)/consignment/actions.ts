"use server";

import { revalidatePath } from "next/cache";
import { requireStaff, supabase } from "@/lib/supabase";
import { revalidateStorefront } from "@/lib/storefront";
import { todaySA } from "@takemore/core";

type Result = { ok: true; href?: string } | { ok: false; error: string };
const read = (data: FormData, key: string) => String(data.get(key) ?? "").trim();
const money = (data: FormData): number => {
  const amount = read(data,"amount").replace(",",".");
  return /^\d+(\.\d{1,2})?$/.test(amount) ? Math.round(Number(amount) * 100) : 0;
};
const errorMessage = (error: { message: string }) => error.message.includes("violates check constraint")
  ? "Check the required fields, dates and amounts."
  : error.message;

export async function saveSupplier(id: string | null, data: FormData): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const details = {
    name: read(data,"name"),
    email: read(data,"email") || null,
    phone: read(data,"phone") || null,
    payment_details: read(data,"payment_details") || null,
    private_notes: read(data,"private_notes") || null,
  };
  if (!details.name) return { ok: false, error: "Enter the supplier's name." };
  const write = id ? client.from("consignment_suppliers").update(details).eq("id",id)
    : client.from("consignment_suppliers").insert(details);
  const result = await write.select("id").single();
  if (result.error) return { ok: false, error: errorMessage(result.error) };
  const href = `/consignment/${result.data.id}`;
  revalidatePath("/consignment");
  revalidatePath(href);
  return id ? { ok: true } : { ok: true, href };
}

export async function receiveBatch(supplierId: string, data: FormData): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const raw = read(data,"supplier_percent");
  const percent = Number(raw);
  const date = read(data,"received_on");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw) || percent < 0 || percent > 100 || !date || date > todaySA()) {
    return { ok: false, error: "Enter the received date and a supplier percentage from 0 to 100." };
  }
  const { error } = await client.from("consignment_batches").insert({
    supplier_id: supplierId, received_on: date, supplier_bps: Math.round(percent * 100),
    expense_treatment: read(data,"expense_treatment"),
  });
  if (error) return { ok: false, error: errorMessage(error) };
  revalidatePath("/consignment");
  revalidatePath(`/consignment/${supplierId}`);
  return { ok: true };
}

export async function assignBatch(itemId: string, data: FormData): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const { error } = await client.rpc("assign_consignment_units", {
    p_item_id: itemId, p_batch_id: read(data,"batch_id"), p_unit_ids: data.getAll("unit_id").map(String),
  });
  if (error) return { ok: false, error: errorMessage(error) };
  revalidatePath(`/items/${itemId}`);
  revalidatePath("/consignment/[id]", "page");
  return { ok: true };
}

export async function returnSupplierUnit(supplierId: string, unitId: string): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const { error, data: itemId } = await client.rpc("return_consignment_unit", { p_unit_id: unitId });
  if (error) return { ok: false, error: errorMessage(error) };
  await revalidateStorefront(itemId);
  revalidatePath(`/items/${itemId}`);
  revalidatePath("/items");
  revalidatePath(`/consignment/${supplierId}`);
  return { ok: true };
}

export async function recordExpense(supplierId: string, batchId: string, data: FormData, requestId: string): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const { error } = await client.rpc("record_consignment_expense", {
    p_request_id: requestId, p_batch_id: batchId, p_kind: read(data,"kind"), p_paid_by: read(data,"paid_by"),
    p_cents: money(data), p_date: read(data,"date"), p_memo: read(data,"memo"), p_unit_ids: data.getAll("unit_id").map(String),
  });
  if (error) return { ok: false, error: errorMessage(error) };
  revalidatePath(`/consignment/${supplierId}`);
  return { ok: true };
}

export async function recordPayout(supplierId: string, data: FormData, requestId: string): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const { error } = await client.rpc("record_consignment_payout", {
    p_request_id: requestId, p_supplier_id: supplierId, p_cents: money(data),
    p_date: read(data,"date"), p_method: read(data,"method"), p_reference: read(data,"reference"),
  });
  if (error) return { ok: false, error: errorMessage(error) };
  revalidatePath(`/consignment/${supplierId}`);
  return { ok: true };
}
