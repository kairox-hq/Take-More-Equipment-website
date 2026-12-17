import { purchaseClient, purchaseFileName, purchasePrivateHeaders, readEvidence, uuid } from "@/lib/purchases";

export const dynamic = "force-dynamic";

const extensions: Record<string, string> = {
  "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp",
};


export async function GET(_request: Request, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  const client = await purchaseClient();
  const { id, documentId } = await params;
  if (!client || !uuid(id) || !uuid(documentId)) return new Response(null, { status: 404, headers: purchasePrivateHeaders });

  const { data } = await client.from("purchase_documents").select("*").eq("purchase_id", id).eq("id", documentId)
    .not("ready_at", "is", null).maybeSingle();
  if (!data) return new Response(null, { status: 404, headers: purchasePrivateHeaders });
  const { error } = await client.rpc("log_purchase_download", { p_purchase_id: id, p_entity_id: documentId, p_action: "document_download" });
  if (error) return new Response(null, { status: 503, headers: purchasePrivateHeaders });

  const stream = await readEvidence(data);
  if (!stream) return new Response("Could not retrieve this document.", { status: 503, headers: purchasePrivateHeaders });
  const suffix = extensions[data.content_type];
  const filename = data.file_name.toLowerCase().endsWith(suffix) ? data.file_name : data.file_name + suffix;
  return new Response(stream, { headers: {
    ...purchasePrivateHeaders,
    "Content-Type": data.content_type,
    "Content-Disposition": purchaseFileName(filename),
  } });
}
