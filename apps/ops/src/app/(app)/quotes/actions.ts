"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff, supabase } from "@/lib/supabase";
import { revalidateStorefront } from "@/lib/storefront";
import { issuerFromEnv } from "@/lib/invoice";
import { captureCustomer } from "@/lib/customer-record";
import { cleanCustomerDetails, type CustomerForm } from "@/lib/customer";
import type { LeadSource } from "@takemore/core";
import { updateLead } from "../leads/actions";

type Result = { ok: true; notice?: string; orderId?: string } | { ok: false; error: string };

function refreshQuote(id: string) {
  revalidatePath("/quotes");
  revalidatePath(`/quotes/${id}`);
}

export async function openQuote(): Promise<never> {
  await requireStaff();
  const client = await supabase();
  const { data, error } = await client.rpc("open_quote");
  if (error || !data) throw new Error("Could not open a quote.");
  revalidatePath("/quotes");
  redirect(`/quotes/${data}`);
}

export async function selectQuoteCustomer(id: string, leadId: string | null): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const { error } = await client.rpc("set_quote_customer", { p_quote_id: id, p_lead_id: leadId });
  if (error) return { ok: false, error: error.message };
  refreshQuote(id);
  return { ok: true };
}

export async function createQuoteCustomer(id: string, input: CustomerForm & { source: LeadSource }): Promise<Result> {
  const customer = await captureCustomer(input);
  if (!customer.ok) return customer;
  const result = await selectQuoteCustomer(id, customer.id);
  return result.ok && customer.existing ? { ok: true, notice: "Existing customer attached." } : result;
}

export async function editQuoteCustomer(id: string, leadId: string, input: CustomerForm): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const { data, error } = await client.from("quotes").select("lead_id,issued_at").eq("id", id).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (data?.lead_id !== leadId || data.issued_at) return { ok: false, error: "Refresh the quote before editing." };
  const result = await updateLead(leadId, cleanCustomerDetails(input));
  if (result.ok) refreshQuote(id);
  return result;
}

export async function addQuoteUnits(id: string, ref: { code?: string; itemId?: string; quantity: number }): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const { data, error } = await client.rpc("add_quote_units", {
    p_quote_id: id, p_quantity: ref.quantity, p_code: ref.code, p_item_id: ref.itemId,
  });
  if (error) return { ok: false, error: error.message };
  refreshQuote(id);
  return { ok: true, notice: `${data?.length ?? 0} unit(s) added to the quote.` };
}

export async function changeQuoteLine(id: string, lineId: string, cents: number | null): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const { error } = await client.rpc("change_quote_line", { p_quote_id: id, p_line_id: lineId, p_cents: cents });
  if (error) return { ok: false, error: error.message };
  refreshQuote(id);
  return { ok: true };
}

export async function issueQuote(id: string): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const issuer = issuerFromEnv();
  if (!issuer.ok) return { ok: false, error: issuer.error };
  const { error } = await client.rpc("issue_quote", { p_quote_id: id, p_issuer: issuer.issuer });
  if (error) return { ok: false, error: error.message };
  refreshQuote(id);
  return { ok: true, notice: "Quote ready to print or save." };
}

export async function convertQuote(id: string): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const { data, error } = await client.rpc("convert_quote", { p_quote_id: id });
  if (error || !data) return { ok: false, error: error?.message ?? "The quote could not be converted." };
  const { data: lines } = await client.from("order_lines").select("item_id").eq("order_id", data);
  await Promise.all([...new Set(lines?.map(line => line.item_id) ?? [])].map(itemId => revalidateStorefront(itemId)));
  refreshQuote(id);
  revalidatePath("/orders");
  revalidatePath("/items");
  return { ok: true, orderId: data };
}

export async function discardQuote(id: string): Promise<Result> {
  await requireStaff();
  const client = await supabase();
  const { error } = await client.rpc("discard_quote", { p_quote_id: id });
  if (error) return { ok: false, error: error.message };
  refreshQuote(id);
  return { ok: true };
}
