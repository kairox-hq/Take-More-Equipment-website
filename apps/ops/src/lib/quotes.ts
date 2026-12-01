import { supabase } from "./supabase";
import type { InvoiceDocument } from "@takemore/core";

export async function getQuoteDocument(id: string): Promise<InvoiceDocument | null> {
  const client = await supabase();
  const { data, error } = await client.from("quotes").select("document").eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load this quote.");
  return (data?.document as InvoiceDocument | null) ?? null;
}

export const QUOTE_CUSTOMER_FIELDS = "id,full_name,business_name,email,phone,vat_number,business_registration_number,billing_address";
