import { sellerPurchasePdf } from "@/lib/purchase-pdf";
import { renderVisitPurchasePdf } from "@/lib/purchase-visit-pdf";
import { purchaseClient, purchaseFileName, purchasePrivateHeaders, uuid } from "@/lib/purchases";
import type { SellerFormSnapshot, VisitPurchaseFormSnapshot } from "@/lib/purchase-types";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string; formId: string }> }) {
  const client = await purchaseClient();
  const { id, formId } = await params;
  if (!client || !uuid(id) || !uuid(formId)) return new Response(null, { status: 404, headers: purchasePrivateHeaders });
  const { data } = await client.from("purchase_forms").select("snapshot, revision").eq("id", formId).eq("purchase_id", id).maybeSingle();
  if (!data) return new Response(null, { status: 404, headers: purchasePrivateHeaders });
  const { error } = await client.rpc("log_purchase_download", { p_purchase_id: id, p_entity_id: formId, p_action: "form_download" });
  if (error) return new Response(null, { status: 503, headers: purchasePrivateHeaders });

  const form = data.snapshot as SellerFormSnapshot | VisitPurchaseFormSnapshot;
  const pdf = form.template_version === 2
    ? await renderVisitPurchasePdf(form, data.revision)
    : await sellerPurchasePdf(form, data.revision);
  const download = new URL(request.url).searchParams.get("download") === "1";
  return new Response(new Uint8Array(pdf), { headers: {
    ...purchasePrivateHeaders, "Content-Type": "application/pdf",
    "Content-Disposition": purchaseFileName(`${form.number}-purchase-r${data.revision}.pdf`, download ? "attachment" : "inline"),
  } });
}
