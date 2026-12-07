import { NextResponse } from "next/server";
import { getStock, getVocabulary } from "@/lib/stock";

/**
 * The index behind the search and menu overlays.
 *
 * Both live inside the navbar, which is on every page including the blog and
 * the policy pages — so threading the full catalogue into them as props would
 * mean every page paying for data most visitors never open. Fetch when
 * someone opens search or the menu.
 *
 * Lean on purpose: the six fields a result row renders, nothing else.
 */
export async function GET() {
  const stock = await getStock();
  const vocabulary = await getVocabulary(stock);

  return NextResponse.json(
    {
      divisions: vocabulary.divisions,
      categories: vocabulary.categories,
      items: stock.map((item) => ({
        slug: item.slug,
        sku: item.sku,
        segments: item.segments,
        title: item.title,
        brand: item.brand,
        category: item.category,
        grade: item.grade,
        price: item.price,
        image: item.images[0] ?? null,
        sold: !!item.sold,
        availability: item.availability ?? "available",
        tags: item.tags,
      })),
    },
    {
      // Let getStock() cache the data so OPS can invalidate it for every view.
      headers: { "cache-control": "private, no-store" },
    }
  );
}
