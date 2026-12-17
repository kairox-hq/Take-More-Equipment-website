import type { Database } from "@takemore/db";
import { randsExact } from "@takemore/core";
import { encodeCsv } from "@/lib/csv";
import { renderPurchasePdf, type PdfSection } from "@/lib/purchase-pdf";
import {
  listPurchases, purchaseClient, purchaseFileName, purchasePrivateHeaders, uuid, validPurchaseFilters,
  type PurchaseClient,
} from "@/lib/purchases";
import { IDENTITY_CHECKS, purchaseDate, type PurchaseFilters, type SellerSnapshot } from "@/lib/purchase-types";

export const dynamic = "force-dynamic";

const encoder = new TextEncoder();

type Entry = Database["public"]["Views"]["purchase_register_entries"]["Row"];

const CSV_HEADER = [
  "Purchase", "Paper reference", "Status", "Acquisition date and time (SAST)", "Staff member",
  "Seller", "ID type", "Issuing country", "Seller ID / passport", "Identity verification", "Seller address", "Seller telephone",
  "ID copy on file", "Signed form on file", "Stock code", "Unit code", "Paper item", "Description",
  "Brand", "Model", "Serial or identifying features", "Condition", "Quantity on purchase line",
  "Purchase price for line (ZAR)", "Agreed batch price (ZAR)", "Amount paid to seller (ZAR)", "Balance (ZAR)",
  "Disposal date and time (SAST)", "Disposal details", "Sale reference", "Disposal staff member",
  "Recipient", "Recipient ID / passport", "Recipient identity verification", "Recipient address", "Recipient telephone",
];

function recipient(entry: Entry) {
  const details = entry.disposal_recipient as Record<string, string> | null;
  return {
    name: details?.full_name ?? entry.buyer_name,
    phone: details?.telephone ?? entry.buyer_phone,
    document: details?.document_number ?? null,
    address: details?.address ?? null,
    verification: details?.identity_check ?? null,
  };
}

function disposal(entry: Entry) {
  if (entry.sold_at) return { date: entry.sold_at, details: entry.disposal_details ?? "Sold" };
  if (entry.disposed_at) return { date: entry.disposed_at, details: entry.disposal_details };
  if (entry.stock_status === "sold" || entry.stock_status === "handed_over") return { date: null, details: "Sale date not recorded" };
  return { date: null, details: null };
}

function csvEntry(entry: Entry) {
  const seller = entry.seller_snapshot as SellerSnapshot | null;
  const buyer = recipient(entry);
  const outgoing = disposal(entry);
  return [
    entry.purchase_number, entry.paper_reference, entry.void_reason ? "Voided" : "Recorded",
    purchaseDate(entry.purchased_at), entry.staff_name, seller?.full_name ?? null,
    seller?.document_type ?? null, seller?.issuing_country ?? null, seller?.document_number ?? null,
    entry.identity_check ? IDENTITY_CHECKS[entry.identity_check] : null,
    seller?.address ?? null, seller?.telephone ?? null, entry.has_identity_copy ? "Yes" : "No",
    entry.has_signed_form ? "Yes" : "No", entry.stock_code, entry.unit_code, entry.paper_item_number,
    entry.description, entry.brand, entry.model, entry.identifying_features, entry.condition, entry.quantity,
    entry.line_price_cents === null ? null : entry.line_price_cents / 100,
    entry.price_cents === null ? null : entry.price_cents / 100,
    entry.paid_cents === null ? null : entry.paid_cents / 100,
    entry.balance_cents === null ? null : entry.balance_cents / 100,
    purchaseDate(outgoing.date), outgoing.details, entry.sale_reference, entry.disposal_staff,
    buyer.name, buyer.document, buyer.verification, buyer.address, buyer.phone,
  ];
}

function pdfEntry(entry: Entry): PdfSection {
  const seller = entry.seller_snapshot as SellerSnapshot | null;
  const buyer = recipient(entry);
  const outgoing = disposal(entry);
  const price = (amount: number | null) => amount === null ? "Not recorded" : randsExact(amount);
  const lines = [
    `Acquisition: ${purchaseDate(entry.purchased_at)} SAST | Staff: ${entry.staff_name ?? "Not recorded"}`,
    `Seller: ${seller?.full_name ?? "Not recorded"} | Telephone: ${seller?.telephone ?? "Not recorded"}`,
    `Address: ${seller?.address ?? "Not recorded"}`,
    `${seller?.document_type === "passport" ? "Passport" : "ID"}: ${seller?.document_number ?? "Not recorded"} ${seller?.issuing_country ?? ""} | ${IDENTITY_CHECKS[entry.identity_check ?? ""] ?? "Verification not recorded"}`,
    `ID copy: ${entry.has_identity_copy ? "On file" : "Missing"} | Signed form: ${entry.has_signed_form ? "On file" : "Missing"}`,
    entry.description ?? "No recorded items",
    [entry.brand, entry.model, entry.condition && `Condition: ${entry.condition}`].filter(Boolean).join(" | "),
    ...(entry.identifying_features ? [`Serial or identifying features: ${entry.identifying_features}`] : []),
    `Line price: ${price(entry.line_price_cents)} | Batch price: ${price(entry.price_cents)} | Paid: ${price(entry.paid_cents)} | Balance: ${price(entry.balance_cents)}`,
  ];
  if (entry.void_reason) lines.unshift(`Voided: ${entry.void_reason}`);
  if (outgoing.details || outgoing.date) {
    lines.push(`Disposal: ${purchaseDate(outgoing.date) || "Date not recorded"} | ${outgoing.details ?? ""}${entry.sale_reference ? ` | Sale ${entry.sale_reference}` : ""}`);
    lines.push(`Disposal staff: ${entry.disposal_staff ?? "Not recorded"} | Recipient: ${buyer.name ?? "Not recorded"}`);
    lines.push(`Recipient ID: ${buyer.document ?? "Not recorded"} | Identity verification: ${buyer.verification ?? "Not recorded"}`);
    lines.push(`Recipient address: ${buyer.address ?? "Not recorded"} | Telephone: ${buyer.phone ?? "Not recorded"}`);
  } else {
    lines.push(`Disposal: ${entry.line_id ? "Not recorded" : "No stock linked"}`);
  }
  return {
    heading: [entry.purchase_number, entry.unit_code ?? entry.stock_code, entry.paper_reference && `Paper ${entry.paper_reference}`,
      entry.paper_item_number && `Item ${entry.paper_item_number}`].filter(Boolean).join(" | "),
    lines: lines.filter(Boolean),
  };
}

async function readEntries(client: PurchaseClient, purchaseId: string, filters: PurchaseFilters, ceiling: number) {
  const matches = filters.query && !purchaseId
    ? await listPurchases(client, { query: filters.query, from: null, to: null }, 0, 250)
    : null;
  if (matches && !matches.length) return [];
  if ((matches?.length ?? 0) >= 250) return null;

  const rows: Entry[] = [];
  const last = filters.to ? new Date(Date.parse(`${filters.to}T00:00:00+02:00`) + 86400000).toISOString() : null;
  const first = filters.from ? new Date(`${filters.from}T00:00:00+02:00`).toISOString() : null;

  for (let offset = 0; offset <= ceiling; offset += 250) {
    let query = client.from("purchase_register_entries").select("*")
      .order("purchased_at").order("purchase_id").order("line_id").order("unit_id");
    if (purchaseId) query = query.eq("purchase_id", purchaseId);
    if (matches) query = query.in("purchase_id", matches.map(match => match.id));
    if (!purchaseId && (first || last)) {
      query = query.or(["purchased_at", "sold_at", "disposed_at"].map(column => {
        const conditions = [first && `${column}.gte.${first}`, last && `${column}.lt.${last}`].filter(Boolean);
        return conditions.length === 1 ? conditions[0] : `and(${conditions.join(",")})`;
      }).join(","));
    }

    const { data, error } = await query.range(offset, Math.min(offset + 249, ceiling));
    if (error || !data) throw new Error("Could not read the acquisition and disposal register.");
    rows.push(...data);
    if (rows.length > ceiling) return null;
    if (data.length < 250) break;
  }
  return rows;
}

function message(text: string, status: number) {
  return new Response(text, { status, headers: { ...purchasePrivateHeaders, "Content-Type": "text/plain; charset=utf-8" } });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return message("Open this export in OPS.", 403);
  const client = await purchaseClient();
  if (!client) return message("Register not found.", 404);

  const form = await request.formData().catch(() => null);
  if (!form) return message("Invalid register request.", 400);
  const get = (name: string) => String(form.get(name) ?? "");
  const purchaseId = get("purchase_id");
  const filters = validPurchaseFilters(get("query"), get("from"), get("to"));
  if (!filters || (purchaseId && !uuid(purchaseId))) return message("Choose a valid purchase or date range.", 400);
  const csv = get("format") === "csv";
  const entries = await readEntries(client, purchaseId, filters, csv ? 10000 : 250);
  if (entries === null) return message("Choose a narrower search or date range. For larger extracts, use the CSV download.", 422);
  if (purchaseId && !entries.length) return message("Purchase not found.", 404);

  const { error } = await client.rpc("log_purchase_download", {
    p_action: "register_download", ...(purchaseId ? { p_purchase_id: purchaseId } : {}),
  });
  if (error) return message("Could not record this export. Try again.", 503);
  if (csv) {
    let offset = 0;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(encodeCsv([CSV_HEADER]) + "\r\n"));
      },
      pull(controller) {
        if (offset >= entries.length) return controller.close();
        const rows = entries.slice(offset, offset + 50).map(csvEntry);
        controller.enqueue(encoder.encode(encodeCsv(rows).slice(1) + "\r\n"));
        offset += rows.length;
      },
    });
    return new Response(body, { headers: {
      ...purchasePrivateHeaders, "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": purchaseFileName("take-more-acquisition-and-disposal.csv"),
    } });
  }

  const reference = purchaseId ? entries[0]?.purchase_number ?? "" : "Private-seller purchases";
  const pdf = await renderPurchasePdf({
    title: "Acquisition and disposal register", reference,
    subtitle: filters.from || filters.to ? `${filters.from ?? "Earliest"} to ${filters.to ?? "Latest"} (SAST)` : "Transaction times in SAST",
    sections: entries.length ? entries.map(pdfEntry) : [{ lines: ["No records matched this search."] }],
  });
  return new Response(new Uint8Array(pdf), { headers: {
    ...purchasePrivateHeaders, "Content-Type": "application/pdf",
    "Content-Disposition": purchaseFileName("take-more-acquisition-and-disposal.pdf", "inline"),
  } });
}
