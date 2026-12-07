import { centsToRands, gradeLabel, STATUS_LABELS } from "@takemore/core";
import { reportError } from "@takemore/observability";
import { encodeCsv } from "@/lib/csv";
import { photoUrls } from "@/lib/media";
import { storefrontOrigin } from "@/lib/storefront";
import { currentStaff, supabase } from "@/lib/supabase";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const maxItems = 1000;
const batchSize = 75;
const columns = [
  "OPS item number", "Product name", "Category", "Description", "Condition",
  "Width (cm)", "Depth (cm)", "Height (cm)", "Selling price (ZAR)",
  "Available quantity", "Stock status", "Website status", "Website link",
  "Main photo link", "Additional photo links",
];

const errorResponse = (message: string, status: number) =>
  new Response(message, { status, headers: { "Cache-Control": "private, no-store" } });
const toCm = (mm: number | null) => mm === null ? null : mm / 10;

export async function POST(request: Request) {
  if (!await currentStaff()) return errorResponse("Sign in to export stock.", 401);
  const selected: unknown = await request.json().catch(() => null);
  if (!Array.isArray(selected) || selected.length === 0 || selected.length > maxItems ||
      !selected.every((id): id is string => typeof id === "string" && uuid.test(id))) {
    return errorResponse(`Select between 1 and ${maxItems} valid stock items.`, 400);
  }

  const ids = [...new Set(selected.map(id => id.toLowerCase()))];
  const client = await supabase();
  const origin = storefrontOrigin();
  const rows = new Map<string, (string | number | null)[]>();

  for (let offset = 0; offset < ids.length; offset += batchSize) {
    const { data, error } = await client.from("items").select(`
      id, sku, slug, title, description, condition_grade, width_mm, depth_mm, height_mm,
      list_price_cents, available_quantity, status, published_at, website_availability,
      category:categories(name), media:item_media(kind, storage_path, external_url, position)
    `).in("id", ids.slice(offset, offset + batchSize)).is("deleted_at", null)
      .order("position", { referencedTable: "media" })
      .order("id", { referencedTable: "media" });
    if (error) {
      reportError(error, { where: "items/export" });
      return errorResponse("Could not export the stock. Please try again.", 500);
    }

    for (const item of data ?? []) {
      const published = item.published_at !== null && item.website_availability !== "hidden" && item.category !== null;
      const [mainPhoto, ...extraPhotos] = photoUrls(item.media);
      rows.set(item.id, [
        item.sku, item.title, item.category?.name ?? null, item.description,
        item.condition_grade ? gradeLabel(item.condition_grade) : null,
        toCm(item.width_mm), toCm(item.depth_mm), toCm(item.height_mm),
        item.list_price_cents === null ? null : centsToRands(item.list_price_cents),
        item.available_quantity, STATUS_LABELS[item.status], published ? "Published" : "Draft",
        published ? `${origin}/stock/${encodeURIComponent(item.slug)}` : null,
        mainPhoto ?? null, extraPhotos.join("\n"),
      ]);
    }
  }

  const orderedRows = ids.map(id => rows.get(id));
  if (!orderedRows.every(row => row !== undefined)) {
    return errorResponse("One of the selected items is no longer in Stock. Refresh and select again.", 409);
  }

  const csv = encodeCsv([columns, ...orderedRows]);
  return new Response(csv, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="takemore-stock.csv"',
    "Cache-Control": "private, no-store",
  } });
}
