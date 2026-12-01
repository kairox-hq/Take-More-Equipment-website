import "server-only";
import { CUSTOMER_SOURCES, normalisePhone, type LeadSource } from "@takemore/core";
import { cleanCustomerDetails, type CustomerForm } from "./customer";
import { requireStaff, supabase } from "./supabase";

export async function captureCustomer(input: CustomerForm & { source: LeadSource }): Promise<
  { ok: true; id: string; existing: boolean } | { ok: false; error: string }
> {
  const staff = await requireStaff();
  const client = await supabase();

  if (!CUSTOMER_SOURCES.some(source => source === input.source)) return { ok: false, error: "Choose how the customer reached us." };
  const details = cleanCustomerDetails(input);
  const { email, phone } = details;

  const { data, error } = await client
    .from("leads")
    .insert({
      ...details,
      source: input.source,
      created_by: staff.userId,
    })
    .select("id")
    .single();

  let leadId = data?.id ?? null;

  if (error) {
    const duplicate =
      error.message.includes("leads_email_key") || error.message.includes("leads_phone_key");
    if (!duplicate) return { ok: false, error: error.message };

    const normalisedPhone = normalisePhone(phone);
    const [emailMatch, phoneMatch] = await Promise.all([
      email ? client.from("leads").select("id,email").is("deleted_at", null)
        .ilike("email", email.replace(/[\\%_]/g, "\\$&")) : null,
      normalisedPhone ? client.from("leads").select("id").is("deleted_at", null)
        .eq("phone_e164", normalisedPhone).maybeSingle() : null,
    ]);
    if (emailMatch?.error || phoneMatch?.error) return { ok: false, error: error.message };
    const byEmail = emailMatch?.data?.find(row => row.email?.toLowerCase() === email?.toLowerCase());
    const byPhone = phoneMatch?.data;
    if (byEmail && byPhone && byEmail.id !== byPhone.id) {
      return { ok: false, error: "The email and phone belong to different customer profiles. Check the details." };
    }
    leadId = byEmail?.id ?? byPhone?.id ?? null;
    if (!leadId) return { ok: false, error: error.message };
  }

  if (!leadId) return { ok: false, error: "That customer could not be saved." };

  return { ok: true, id: leadId, existing: Boolean(error) };
}
