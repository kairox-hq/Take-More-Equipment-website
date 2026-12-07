import { reportError } from "@takemore/observability";
import { priceStickers, renderPriceStickerPdf } from "@/lib/price-stickers";
import { getItem, getItemUnits } from "@/lib/queries";
import { currentStaff } from "@/lib/supabase";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const noStore = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
const refuse = (message: string, status: number) => new Response(message, { status, headers: noStore });

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!await currentStaff()) return refuse("Sign in to download price stickers.", 401);

  const { id } = await params;
  const unit = new URL(request.url).searchParams.get("unit");
  if (!uuid.test(id) || (unit !== null && !uuid.test(unit))) return refuse("No such stock label.", 404);

  try {
    const [item, units] = await Promise.all([getItem(id), getItemUnits(id)]);
    if (!item) return refuse("No such stock label.", 404);
    const codes = units.filter(row => !row.retired_at && (unit === null || row.id === unit)).map(row => row.code);
    if (codes.length === 0) return refuse("No unit labels to print.", 404);

    const pdf = await renderPriceStickerPdf(priceStickers(item, codes));
    return new Response(new Uint8Array(pdf), { headers: {
      ...noStore,
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="takemore-price-stickers.pdf"',
    } });
  } catch (error) {
    reportError(error, { where: "items/label/pdf" });
    return refuse("Could not create the price stickers. Please try again.", 500);
  }
}
