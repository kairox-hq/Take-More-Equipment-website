import type { Database } from "@takemore/db";

type Tables = Database["public"]["Tables"];
type Functions = Database["public"]["Functions"];
export type Purchase = Tables["purchases"]["Row"];
export type Seller = Tables["purchase_sellers"]["Row"];
export type PurchaseLine = Tables["purchase_lines"]["Row"];
export type PurchasePayment = Tables["purchase_payments"]["Row"];
export type PurchaseDocument = Tables["purchase_documents"]["Row"];
export type PurchaseForm = Tables["purchase_forms"]["Row"];
export type PurchaseAudit = Tables["purchase_audit"]["Row"];
export type RegisterUnit = Database["public"]["Views"]["purchase_unit_register"]["Row"];
export type SellerMatch = Functions["find_purchase_sellers"]["Returns"][number];
export type PurchaseMatch = Functions["find_purchases"]["Returns"][number];
export type PurchaseData = Functions["save_purchase"]["Args"]["p_data"];

export const EVIDENCE_BUCKET = "purchase-evidence";
export const EVIDENCE_BACKUP = "purchase-evidence-backups";
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

export const FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const DOCUMENT_CATEGORIES: Record<string, string> = {
  identity: "ID or passport copy",
  seller_authority: "Seller authority or ownership evidence",
  signed_form: "Signed purchase form",
  payment_proof: "Payment proof",
  item_photo: "Item photo",
  supporting: "Other supporting document",
};
export const IDENTITY_CHECKS: Record<string, string> = {
  pending: "Not checked yet",
  original_id: "Original ID checked",
  original_passport: "Original passport checked",
  other: "Other original identity document checked",
  historical_record: "Recorded from historic paperwork",
};
export const PURCHASE_PAYMENT_METHODS: Record<string, string> = {
  cash: "Cash",
  eft: "EFT / bank transfer",
  card: "Card",
  other: "Other",
};
export const PURCHASE_PAGE_SIZE = 30;

export type PurchaseFilters = { query: string; from: string | null; to: string | null };
export type PurchaseResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type StockChoice = {
  id: string;
  sku: string;
  title: string;
  description: string | null;
  brand: string | null;
  model: string | null;
  condition_grade: string | null;
  units: { id: string; code: string; status: string; available: boolean }[];
  more: boolean;
};

export type SellerSnapshot = {
  full_name: string;
  address: string;
  telephone: string;
  email: string | null;
  document_type: string;
  document_number: string;
  issuing_country: string;
};

export type SellerFormSnapshot = {
  template_version?: 1;
  number: string;
  paper_reference: string | null;
  seller_name: string;
  purchased_at: string;
  staff_name: string;
  price_cents: number;
  paid_cents: number;
  balance_cents: number;
  items: Pick<PurchaseLine, "stock_code" | "paper_item_number" | "description" | "brand" | "model" |
    "identifying_features" | "condition" | "quantity" | "price_cents">[];
  payments: Pick<PurchasePayment, "amount_cents" | "paid_at" | "method" | "reference">[];
};

export type VisitDetails = {
  identity_matched?: boolean;
  identity_checked_by?: string;
  identity_other?: string;
  paper_id_copy_retained?: boolean;
  seller_capacity?: "owner" | "representative";
  authority_details?: string;
  ownership_notes?: string;
  balance_due_on?: string;
  agreed_terms?: string;
  signed_at?: string;
  seller_received_copy?: boolean;
};

export type VisitPurchaseFormSnapshot = Pick<SellerFormSnapshot, "number" | "paper_reference" |
  "purchased_at" | "staff_name" | "price_cents" | "balance_cents"> & {
  template_version: 2;
  seller_id: string;
  next_line_number: number;
  seller: Omit<SellerSnapshot, "email">;
  letterhead: { legal_name: string; registration_number: string; telephone: string; physical_address: string };
  identity_check: string;
  visit_details: VisitDetails;
  id_copy_retained: boolean;
  paid_now_cents: number;
  items: (SellerFormSnapshot["items"][number] & { line_number: number })[];
  payments: (SellerFormSnapshot["payments"][number] & { id: string })[];
};

export function purchaseLineReference(number: string, line: number) {
  return `${number}-${String(line).padStart(2, "0")}`;
}

const southAfricaDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Johannesburg",
  dateStyle: "medium",
  timeStyle: "short",
});

export function purchaseDate(value: string | null) {
  return value ? southAfricaDate.format(new Date(value)) : "";
}

export function localPurchaseDate(value?: string) {
  const date = new Date(value ?? Date.now());
  const local = new Date(date.getTime() + 2 * 60 * 60 * 1000);
  return local.toISOString().slice(0, 16);
}

export const purchaseLink = "inline-flex items-center rounded-xl border border-border px-4 py-2.5 text-sm hover:border-white/25";
