import "server-only";
import { centsToRands } from "@takemore/core";
import { PDFDocument, StandardFonts } from "pdf-lib";

export type PriceSticker = { code: string; lines: [string, string, string] };

type StickerDetails = {
  width_mm: number | null;
  depth_mm: number | null;
  height_mm: number | null;
  list_price_cents: number | null;
};

export function priceStickers(item: StickerDetails, codes: string[]): PriceSticker[] {
  const sizes = [item.width_mm, item.depth_mm, item.height_mm];
  const measured = sizes.map(mm => mm !== null && mm > 0 ? String(mm / 10) : "—");
  const dimensions = measured.every(size => size === "—") ? "—" : measured.join(" × ") + " cm";
  const cents = item.list_price_cents;
  const price = cents !== null && cents > 0 ? "R" + centsToRands(cents).toLocaleString("en-US", {
    minimumFractionDigits: cents % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }) : "On request";

  return codes.map(code => ({
    code,
    lines: [`Item number: ${code}`, `Price: ${price}`, `Dimensions: ${dimensions}`],
  }));
}

export async function renderPriceStickerPdf(stickers: PriceSticker[]): Promise<Uint8Array> {
  const pointsPerMm = 72 / 25.4;
  const width = 50 * pointsPerMm;
  const height = 30 * pointsPerMm;
  const margin = 3 * pointsPerMm;
  const normalSize = 9;
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  for (const { lines } of stickers) {
    const page = pdf.addPage([width, height]);
    lines.forEach((text, index) => {
      const font = index === 0 ? bold : regular;
      const textWidth = font.widthOfTextAtSize(text, normalSize);
      const size = Math.min(normalSize, normalSize * (width - 2 * margin) / textWidth);
      page.drawText(text, { x: margin, y: (21 - 7 * index) * pointsPerMm, font, size });
    });
  }

  return pdf.save();
}
