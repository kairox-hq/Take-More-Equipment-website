import { supabase } from "./supabase";

export type Supplier = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  payment_details: string | null;
  private_notes: string | null;
};

export type ConsignmentBatch = {
  id: string;
  code: string;
  received_on: string;
  supplier_bps: number;
  take_more_bps: number;
  expense_treatment: "deduct_before_split" | "payer_absorbs";
};

export type ConsignmentUnit = {
  unit_id: string;
  item_id: string;
  unit_code: string;
  title: string;
  batch_id: string;
  batch_code: string;
  stock_state: string;
  selling_price_cents: number | null;
  collected_goods_cents: number;
  expenses_cents: number;
  supplier_share_cents: number;
  take_more_share_cents: number;
  supplier_reimbursed_cents: number;
  supplier_earned_cents: number;
  order_id: string | null;
  order_code: string | null;
};

export type ConsignmentReport = {
  supplier: Supplier;
  batches: ConsignmentBatch[];
  units: ConsignmentUnit[];
  expenses: { id: string; batch_code: string; kind: string; paid_by: string; amount_cents: number; incurred_on: string; memo: string | null; units: string[] }[];
  payouts: { id: string; amount_cents: number; paid_on: string; method: string; reference: string }[];
  cancellations: { id: string; unit_code: string; order_code: string; selling_price_cents: number; voided_at: string }[];
};

export async function getConsignmentReport(id: string): Promise<ConsignmentReport | null> {
  const client = await supabase();
  const { data, error } = await client.rpc("consignment_statement", { p_supplier_id: id });
  if (error) throw new Error("Could not load the supplier statement.");
  return data as unknown as ConsignmentReport | null;
}

export async function getConsignmentBatchChoices() {
  const client = await supabase();
  const { data, error } = await client.from("consignment_batches")
    .select("id,code,supplier:consignment_suppliers(name)").order("created_at", { ascending: false });
  if (error) throw new Error("Could not load consignment batches.");
  return data.map(batch => ({ id: batch.id, label: `${batch.code} · ${batch.supplier?.name ?? "Supplier"}` }));
}

export function consignmentBalance(report: ConsignmentReport) {
  const earned = report.units.reduce((sum, unit) => sum + unit.supplier_earned_cents, 0);
  const paid = report.payouts.reduce((sum, payout) => sum + payout.amount_cents, 0);
  return { earned, paid, due: earned - paid };
}

export const expenseTreatment = (treatment: ConsignmentBatch["expense_treatment"]) =>
  treatment === "deduct_before_split" ? "Deduct before splitting and reimburse the payer from proceeds" : "Split the sale price. The payer absorbs expenses.";

export const expensePayer = (payer: string) => payer === "supplier" ? "Supplier" : "Take More";
