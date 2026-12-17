"use server";

import { revalidatePath } from "next/cache";
import { normaliseItemCode, randsToCents, validSegments } from "@takemore/core";
import { createAdminClient } from "@takemore/db/admin";
import {
  evidenceStream, listPurchases, purchaseClient, uuid, validPurchaseFilters,
  type PurchaseClient,
} from "@/lib/purchases";
import {
  DOCUMENT_CATEGORIES, EVIDENCE_BACKUP, EVIDENCE_BUCKET, FILE_TYPES, IDENTITY_CHECKS,
  MAX_DOCUMENT_BYTES, PURCHASE_PAGE_SIZE, PURCHASE_PAYMENT_METHODS, type PurchaseData, type PurchaseDocument,
  type PurchaseMatch, type PurchaseResult, type SellerMatch, type StockChoice,
} from "@/lib/purchase-types";

class FormError extends Error {}

const denied = { ok: false, error: "Purchases access is required." } as const;
const failed = { ok: false, error: "Could not save this change. Try again." } as const;

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

function required(form: FormData, name: string, label: string, min: number, max: number) {
  const value = field(form, name);
  if (value.length < min || value.length > max) throw new FormError(`Enter a valid ${label}.`);
  return value;
}

function id(value: string) {
  if (!uuid(value)) throw new FormError("Choose a valid record and try again.");
  return value;
}

function randValue(form: FormData, name: string, optional = false) {
  const value = field(form, name).replace(",", ".");
  if (!value && optional) return null;
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(value)) {
    throw new FormError("Enter each amount in rand with up to two decimal places.");
  }
  return randsToCents(Number(value));
}

function dateTime(form: FormData, name: string) {
  const local = field(form, name);
  const time = Date.parse(`${local}:00+02:00`);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) || !Number.isFinite(time) ||
    new Date(time + 7200000).toISOString().slice(0, 16) !== local) {
    throw new FormError("Enter a valid date and time.");
  }
  return new Date(time).toISOString();
}

function option(value: string, options: Record<string, string>, label: string) {
  if (!Object.hasOwn(options, value)) throw new FormError(`Choose a ${label}.`);
  return value;
}

const expectedErrors = new Set([
  "The purchase form letterhead is not configured.",
  "Select current payments from this purchase only.",
  "Describe the original identity document checked.",
  "Choose how the seller is authorised to sell.",
  "Shorten the visit details and attach supporting documents if needed.",
  "Reverse recorded payments before changing the seller.",
  "Archive the previous seller documents before changing the seller.",
  "Archive the previous ID copy or signed form before changing the identity document.",
  "Enter a valid due date and signing time.",
  "A selected unit already belongs to a purchase.",
  "Choose a seller.",
  "Enter the staff member who handled the purchase.",
  "The identity check must match the seller document type.",
  "Payment exceeds the outstanding balance.",
  "Price is below the amount already paid.",
  "This purchase has been voided.",
  "This item link has been removed.",
  "One or more units are unavailable for this purchase.",
  "Select the physical units to link.",
  "Stock item not found.",
  "Reverse recorded payments before voiding this purchase.",
  "This disposal is already recorded as a sale.",
  "Remove this unit from active stock before recording its disposal.",
  "Add at least one item before issuing the purchase form.",
  "This purchase already has 100 active documents.",
  "The upload or backup is incomplete.",
]);

function report(error: { code: string; message: string }) {
  if (error.code === "42501") throw new FormError(denied.error);
  if (error.code === "23505" && error.message.includes("purchases_paper_reference_idx")) {
    throw new FormError("That paper reference is already recorded on a purchase.");
  }
  if (error.code === "23505" && error.message.includes("purchase_sellers_document_type")) {
    throw new FormError("That ID or passport is already recorded. Search for the existing seller.");
  }
  if (expectedErrors.has(error.message)) throw new FormError(error.message);
  if (error.code === "23514" || error.code === "23502") {
    throw new FormError("Check the required fields and the amounts entered.");
  }
  throw new Error("Purchase operation failed.");
}

async function action<T>(run: (client: PurchaseClient) => Promise<T>): Promise<PurchaseResult<T>> {
  try {
    const client = await purchaseClient();
    if (!client) return denied;
    return { ok: true, data: await run(client) };
  } catch (error) {
    return error instanceof FormError ? { ok: false, error: error.message } : failed;
  }
}

function refresh(purchaseId: string) {
  revalidatePath("/purchases");
  revalidatePath(`/purchases/${purchaseId}`);
}

export async function searchPurchases(form: FormData, offset: number): Promise<PurchaseResult<PurchaseMatch[]>> {
  return action(async client => {
    const filters = validPurchaseFilters(field(form, "query"), field(form, "from"), field(form, "to"));
    if (!filters) throw new FormError("Choose a valid date range.");
    const start = Number.isSafeInteger(offset) ? Math.min(Math.max(0, offset), 1000000) : 0;
    return listPurchases(client, filters, start, PURCHASE_PAGE_SIZE);
  });
}

export async function searchSellers(query: string): Promise<PurchaseResult<SellerMatch[]>> {
  return action(async client => {
    const { data, error } = await client.rpc("find_purchase_sellers", { p_query: query.trim().slice(0, 120) });
    if (error) report(error);
    return data ?? [];
  });
}

export async function saveSeller(sellerId: string | null, form: FormData) {
  return action(async client => {
    const document = field(form, "document_type");
    if (document !== "id" && document !== "passport") throw new FormError("Choose ID or passport.");
    const issuingCountry = required(form, "issuing_country", "issuing country code", 2, 2).toUpperCase();
    if (!/^[A-Z]{2}$/.test(issuingCountry)) throw new FormError("Use a two-letter country code.");
    const patch = {
      full_name: required(form, "full_name", "full name", 2, 180),
      document_type: document,
      issuing_country: issuingCountry,
      document_number: required(form, "document_number", "ID or passport number", 3, 50),
      address: required(form, "address", "physical address", 5, 500),
      telephone: required(form, "telephone", "telephone number", 7, 40),
      email: field(form, "email") || null,
    };
    const result = sellerId
      ? await client.from("purchase_sellers").update(patch).eq("id", id(sellerId)).select("id").maybeSingle()
      : await client.from("purchase_sellers").insert(patch).select("id").single();
    if (result.error) report(result.error);
    if (!result.data) throw new FormError("Seller not found.");
    revalidatePath(`/purchases/sellers/${result.data.id}`);
    return { href: sellerId ? `/purchases/sellers/${result.data.id}` : `/purchases/new?seller=${result.data.id}` };
  });
}

function visitDetails(form: FormData, verification: string): PurchaseData {
  const dueDate = field(form, "balance_due_on");
  const date = validPurchaseFilters("", dueDate, "");
  if (!date) throw new FormError("Enter a valid balance due date.");
  const identityMatch = field(form, "identity_matched");
  const sellerCapacity = field(form, "seller_capacity");
  if (sellerCapacity && sellerCapacity !== "owner" && sellerCapacity !== "representative") {
    throw new FormError("Choose how the seller is authorised to sell.");
  }
  return {
    identity_matched: identityMatch ? identityMatch === "yes" : null,
    identity_checked_by: field(form, "identity_checked_by") || null,
    identity_other: verification === "other"
      ? required(form, "identity_other", "original identity document checked", 1, 120) : null,
    paper_id_copy_retained: form.get("paper_id_copy_retained") === "on",
    seller_capacity: sellerCapacity || null,
    authority_details: field(form, "authority_details") || null,
    ownership_notes: field(form, "ownership_notes") || null,
    balance_due_on: date.from,
    agreed_terms: field(form, "agreed_terms") || null,
    signed_at: field(form, "signed_at") ? dateTime(form, "signed_at") : null,
    seller_received_copy: form.get("seller_received_copy") === "on",
  };
}

export async function saveBatch(purchaseId: string | null, form: FormData) {
  return action(async client => {
    const staff = field(form, "staff_id");
    const initialPaid = purchaseId ? 0 : randValue(form, "initial_paid", true) ?? 0;
    const verification = option(field(form, "identity_check"), IDENTITY_CHECKS, "method of identity verification");
    const input: PurchaseData = {
      seller_id: id(field(form, "seller_id")),
      staff_id: staff ? id(staff) : null,
      staff_name: staff ? null : required(form, "staff_name", "staff name", 1, 180),
      purchased_at: dateTime(form, "purchased_at"),
      identity_check: verification,
      visit_details: visitDetails(form, verification),
      paper_reference: field(form, "paper_reference") || null,
      price_cents: randValue(form, "price"),
      refresh_seller: form.get("refresh_seller") === "on",
      initial_paid_cents: initialPaid,
      initial_method: initialPaid ? option(field(form, "initial_method"), PURCHASE_PAYMENT_METHODS, "payment method") : null,
      initial_reference: field(form, "initial_reference") || null,
    };
    const { data, error } = await client.rpc("save_purchase", {
      p_request_id: id(purchaseId ?? field(form, "request_id")), p_data: input, p_edit: purchaseId !== null,
    });
    if (error) report(error);
    if (!data) throw new Error("No purchase ID.");
    refresh(data);
    return { href: `/purchases/${data}` };
  });
}

export async function addPayment(purchaseId: string, form: FormData) {
  return action(async client => {
    const { error } = await client.rpc("record_purchase_payment", {
      p_request_id: id(field(form, "request_id")), p_purchase_id: id(purchaseId),
      p_data: {
        amount_cents: randValue(form, "amount"),
        paid_at: dateTime(form, "paid_at"),
        method: option(field(form, "method"), PURCHASE_PAYMENT_METHODS, "payment method"),
        reference: field(form, "reference") || null,
      },
    });
    if (error) report(error);
    refresh(purchaseId);
  });
}

export async function findPurchaseStock(value: string): Promise<PurchaseResult<StockChoice | null>> {
  return action(async client => {
    const [code, unitNumber, extra] = value.trim().split(".");
    const sku = normaliseItemCode(code);
    if (!sku || extra !== undefined || (unitNumber !== undefined && !/^\d{1,5}$/.test(unitNumber))) {
      throw new FormError("Enter an OPS stock code such as A202 or A202.1.");
    }
    const { data: item, error } = await client.from("items").select("id, sku, title, description, brand, model, condition_grade")
      .eq("sku", sku).is("deleted_at", null).maybeSingle();
    if (error) report(error);
    if (!item) return null;

    const units = client.from("item_units").select("id, code, status, consignment_batch_id")
      .eq("item_id", item.id).is("retired_at", null).order("unit_number").limit(101);
    const listed = await (unitNumber === undefined ? units : units.eq("code", `${sku}.${Number(unitNumber)}`));
    if (listed.error) report(listed.error);
    const shown = (listed.data ?? []).slice(0, 100);
    const linked = shown.length
      ? await client.from("purchase_units").select("unit_id").in("unit_id", shown.map(unit => unit.id)).is("released_at", null)
      : { data: [], error: null };
    if (linked.error) report(linked.error);
    const assigned = new Set((linked.data ?? []).map(unit => unit.unit_id));
    return {
      ...item, more: (listed.data?.length ?? 0) > 100,
      units: shown.map(unit => ({
        id: unit.id, code: unit.code, status: unit.status,
        available: unit.consignment_batch_id === null && !assigned.has(unit.id),
      })),
    };
  });
}

export async function saveLine(purchaseId: string, lineId: string | null, form: FormData) {
  return action(async client => {
    const stock = field(form, "item_id");
    const unitIds = form.getAll("unit_id").map(value => id(String(value)));
    const segment = field(form, "segment");
    const description = required(form, "description", "description", 2, 1200);
    const repairs = randValue(form, "repairs", true) ?? 0;
    const other = randValue(form, "other", true) ?? 0;
    if (!lineId && !stock && !validSegments([segment])) throw new FormError("Choose the stock collection.");
    if (!lineId && stock && !unitIds.length) throw new FormError("Select the physical units to link.");
    const { error } = await client.rpc("save_purchase_line", {
      p_request_id: id(lineId ?? field(form, "request_id")), p_purchase_id: id(purchaseId),
      p_data: {
        edit: lineId !== null,
        item_id: stock ? id(stock) : null,
        unit_ids: unitIds,
        quantity: field(form, "quantity") || null,
        segment,
        paper_item_number: field(form, "paper_item_number") || null,
        description,
        brand: field(form, "brand") || null,
        model: field(form, "model") || null,
        identifying_features: required(form, "identifying_features", "serial number or identifying features", 2, 400),
        condition: required(form, "condition", "condition", 1, 200),
        price_cents: randValue(form, "price", true),
        transport_cents: randValue(form, "transport", true) ?? 0,
        cleaning_cents: randValue(form, "cleaning", true) ?? 0,
        repairs_cents: repairs,
        repairs_note: repairs ? required(form, "repairs_note", "repair description", 1, 400) : field(form, "repairs_note") || null,
        other_cents: other,
        other_note: other ? required(form, "other_note", "other cost description", 1, 400) : field(form, "other_note") || null,
      },
    });
    if (error) report(error);
    refresh(purchaseId);
    revalidatePath("/items");
  });
}

export async function correctPurchase(purchaseId: string, kind: "purchase" | "line" | "payment" | "document", recordId: string, form: FormData) {
  return action(async client => {
    const reason = required(form, "reason", "reason", 3, 400);
    const p_purchase_id = id(purchaseId);
    const result = await (kind === "purchase"
      ? client.rpc("void_purchase", { p_purchase_id, p_reason: reason })
      : kind === "line"
        ? client.rpc("remove_purchase_line", { p_purchase_id, p_line_id: id(recordId), p_reason: reason })
        : kind === "payment"
          ? client.rpc("reverse_purchase_payment", { p_purchase_id, p_payment_id: id(recordId), p_reason: reason })
          : client.rpc("archive_purchase_document", { p_purchase_id, p_document_id: id(recordId), p_reason: reason }));
    if (result.error) report(result.error);
    refresh(purchaseId);
  });
}

export async function recordDisposal(purchaseId: string, lineId: string, unitId: string, form: FormData) {
  return action(async client => {
    const { error } = await client.rpc("record_purchase_disposal", {
      p_purchase_id: id(purchaseId), p_line_id: id(lineId), p_unit_id: id(unitId),
      p_at: dateTime(form, "disposed_at"), p_details: required(form, "disposal_details", "disposal details", 3, 1000),
      p_recipient: {
        staff: field(form, "disposal_staff"),
        full_name: field(form, "recipient_name"),
        document_number: field(form, "recipient_document"),
        identity_check: field(form, "recipient_identity_check"),
        address: field(form, "recipient_address"),
        telephone: field(form, "recipient_telephone"),
      },
    });
    if (error) report(error);
    refresh(purchaseId);
  });
}

export async function issueForm(purchaseId: string, form: FormData) {
  return action(async client => {
    const p_payment_ids = form.getAll("acknowledged_payment").map(value => id(String(value)));
    const { error } = await client.rpc("issue_visit_purchase_form", { p_purchase_id: id(purchaseId), p_payment_ids });
    if (error) report(error);
    refresh(purchaseId);
  });
}

export async function reserveDocument(purchaseId: string, requestId: string, input: {
  category: string; lineId: string | null; name: string; contentType: string; size: number;
}) {
  return action(async client => {
    const category = option(input.category, DOCUMENT_CATEGORIES, "document type");
    if (!FILE_TYPES.includes(input.contentType) || (category === "item_photo" && !input.contentType.startsWith("image/"))) {
      throw new FormError("Choose a PDF, JPEG, PNG or WebP file for this document type.");
    }
    if (!Number.isInteger(input.size) || input.size < 1 || input.size > MAX_DOCUMENT_BYTES) {
      throw new FormError("Each file must be between 1 byte and 25 MB.");
    }
    const { data, error } = await client.rpc("reserve_purchase_document", {
      p_request_id: id(requestId), p_purchase_id: id(purchaseId),
      p_data: {
        category,
        line_id: input.lineId ? id(input.lineId) : null,
        file_name: input.name.trim().slice(0, 180),
        content_type: input.contentType,
        size_bytes: input.size,
      },
    });
    if (error) report(error);
    if (!data) throw new Error("Could not reserve document.");
    return { path: data.object_key, ready: data.ready_at !== null };
  });
}

async function matchesFileType(document: PurchaseDocument) {
  const stream = await evidenceStream(document, EVIDENCE_BUCKET);
  if (!stream) return false;
  const reader = stream.getReader();
  const prefix = new Uint8Array(12);
  let count = 0;
  try {
    while (count < prefix.length) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const bytes = chunk.value.subarray(0, prefix.length - count);
      prefix.set(bytes, count);
      count += bytes.length;
    }
  } finally {
    await reader.cancel();
  }
  const text = String.fromCharCode(...prefix);
  const png = [137, 80, 78, 71, 13, 10, 26, 10];
  switch (document.content_type) {
    case "application/pdf": return text.startsWith("%PDF-");
    case "image/jpeg": return prefix[0] === 255 && prefix[1] === 216 && prefix[2] === 255;
    case "image/png": return png.every((byte, index) => prefix[index] === byte);
    case "image/webp": return text.startsWith("RIFF") && text.slice(8) === "WEBP";
    default: return false;
  }
}

export async function finishDocument(purchaseId: string, documentId: string) {
  return action(async client => {
    const result = await client.from("purchase_documents").select("*").eq("id", id(documentId))
      .eq("purchase_id", id(purchaseId)).is("archived_reason", null).maybeSingle();
    if (result.error) report(result.error);
    const document = result.data;
    if (!document) throw new FormError("Document not found.");
    if (document.ready_at) return;
    const { data: batch } = await client.from("purchases").select("id").eq("id", purchaseId).is("void_reason", null).maybeSingle();
    if (!batch) throw new FormError("This purchase has been voided.");

    if (!(await matchesFileType(document))) {
      throw new FormError("The upload is incomplete or does not match the selected file type.");
    }
    await createAdminClient().storage.from(EVIDENCE_BUCKET)
      .copy(document.object_key, document.object_key, { destinationBucket: EVIDENCE_BACKUP });
    // If this is a retry after the copy completed, the database still verifies both objects.
    const { error } = await client.rpc("finish_purchase_document", {
      p_purchase_id: purchaseId, p_document_id: documentId,
    });
    if (error) report(error);
    refresh(purchaseId);
  });
}
