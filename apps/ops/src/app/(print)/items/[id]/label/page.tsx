import { notFound } from "next/navigation";
import { priceStickers } from "@/lib/price-stickers";
import { getItem, getItemUnits } from "@/lib/queries";
import UnitLabels from "@/components/UnitLabels";
import PriceStickers from "./PriceStickers";

export const dynamic = "force-dynamic";

export default async function LabelPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ unit?: string; format?: string }>;
}) {
  const [{ id }, { unit, format }] = await Promise.all([params, searchParams]);
  const [item, units] = await Promise.all([getItem(id), getItemUnits(id)]);
  if (!item) notFound();
  const selected = units.filter(u => !u.retired_at && (!unit || u.id === unit));
  if (unit && !selected.length) notFound();
  if (format === "sticker") {
    const backHref = `/items/${item.id}`;
    const unitQuery = unit ? `?unit=${encodeURIComponent(unit)}` : "";
    return <PriceStickers stickers={priceStickers(item, selected.map(entry => entry.code))}
      backHref={backHref} unitLabelsHref={`${backHref}/label${unitQuery}`} pdfHref={`${backHref}/label/pdf${unitQuery}`} />;
  }

  return <UnitLabels backHref={`/items/${item.id}`} backLabel="Back to the listing"
    labels={selected.map(u => ({ code: u.code, title: item.title, descriptor: [item.brand, item.model].filter(Boolean).join(" ") }))} />;
}
