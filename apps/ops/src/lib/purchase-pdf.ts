import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { randsExact } from "@takemore/core";
import { purchaseDate, PURCHASE_PAYMENT_METHODS, type SellerFormSnapshot } from "./purchase-types";

const size: [number, number] = [595.28, 841.89];
const margin = 40;
const width = size[0] - margin * 2;
const brand = rgb(0.07, 0.25, 0.26);
const ink = rgb(0.12, 0.14, 0.14);
const muted = rgb(0.33, 0.38, 0.37);

export type PdfSection = { heading?: string; lines: string[] };

function printable(value: string, font: PDFFont) {
  const glyphs = new Set(font.getCharacterSet());
  return Array.from(value.normalize("NFC").replace(/\s+/g, " ").trim())
    .map(char => glyphs.has(char.codePointAt(0) ?? 0) ? char : "?").join("");
}

function wrap(value: string, font: PDFFont, fontSize: number) {
  const result: string[] = [];
  let line = "";
  for (const word of printable(value, font).split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, fontSize) <= width) {
      line = next;
      continue;
    }
    if (line) result.push(line);
    line = "";
    for (const char of word) {
      if (font.widthOfTextAtSize(line + char, fontSize) > width) {
        result.push(line);
        line = "";
      }
      line += char;
    }
  }
  if (line) result.push(line);
  return result;
}

export async function renderPurchasePdf(input: {
  title: string; reference: string; subtitle?: string; sections: PdfSection[]; signatures?: boolean;
}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${input.title} ${input.reference}`.trim());
  pdf.setAuthor("Take More Equipment");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const createPage = () => {
    const page = pdf.addPage(size);
    page.drawText("TAKE MORE EQUIPMENT", { x: margin, y: 795, size: 10, font: bold, color: brand });
    page.drawText(printable(input.title, bold), { x: margin, y: 765, size: 22, font: bold, color: ink });
    page.drawText(printable(input.reference, bold), { x: margin, y: 743, size: 13, font: bold, color: brand });
    if (input.subtitle) page.drawText(printable(input.subtitle, regular), { x: margin, y: 724, size: 9, font: regular, color: muted });
    page.drawLine({ start: { x: margin, y: 714 }, end: { x: size[0] - margin, y: 714 }, thickness: 1, color: brand });
    return page;
  };

  let page = createPage();
  let y = 694;
  function space(points: number) {
    if (y - points >= 64) return;
    page = createPage();
    y = 694;
  }
  function draw(value: string, font: PDFFont, fontSize: number) {
    for (const line of wrap(value, font, fontSize)) {
      space(15);
      page.drawText(line, { x: margin, y, size: fontSize, font, color: ink });
      y -= 15;
    }
  }
  for (const section of input.sections) {
    space(section.heading ? 38 : 16);
    if (section.heading) draw(section.heading, bold, 11);
    for (const value of section.lines) draw(value, regular, 10);
    y -= 10;
  }
  if (input.signatures) {
    space(82);
    y -= 22;
    page.drawLine({ start: { x: margin, y }, end: { x: margin + 210, y }, thickness: 0.5, color: ink });
    page.drawLine({ start: { x: margin + 265, y }, end: { x: size[0] - margin, y }, thickness: 0.5, color: ink });
    page.drawText("Seller signature", { x: margin, y: y - 15, size: 9, font: regular, color: muted });
    page.drawText("Take More staff signature", { x: margin + 265, y: y - 15, size: 9, font: regular, color: muted });
  }
  const pages = pdf.getPages();
  pages.forEach((part, index) => {
    const footer = [input.reference, `Page ${index + 1} of ${pages.length}`].filter(Boolean).join("   |   ");
    part.drawText(printable(footer, regular), { x: margin, y: 34, size: 9, font: regular, color: muted });
  });
  return pdf.save();
}

export function sellerPurchasePdf(form: SellerFormSnapshot, revision: number) {
  return renderPurchasePdf({
    title: "Purchase record", reference: form.number,
    subtitle: `Revision ${revision}  |  ${purchaseDate(form.purchased_at)} SAST`,
    sections: [
      { lines: [
        `Seller: ${form.seller_name}`, `Staff member: ${form.staff_name}`,
        ...(form.paper_reference ? [`Paper form reference: ${form.paper_reference}`] : []),
      ] },
      ...form.items.map(item => ({
        heading: [item.stock_code, item.paper_item_number && `Paper item ${item.paper_item_number}`, `Quantity ${item.quantity}`].filter(Boolean).join(" | "),
        lines: [
          item.description, [item.brand, item.model].filter(Boolean).join(" "),
          `Serial number or identifying features: ${item.identifying_features}`, `Condition: ${item.condition}`,
          ...(item.price_cents === null ? [] : [`Purchase cost: ${randsExact(item.price_cents)}`]),
        ],
      })),
      { heading: "Purchase totals", lines: [
        `Agreed purchase price: ${randsExact(form.price_cents)}`, `Paid: ${randsExact(form.paid_cents)}`,
        `Outstanding: ${randsExact(form.balance_cents)}`,
      ] },
      ...form.payments.map(payment => ({ lines: [
        [purchaseDate(payment.paid_at), PURCHASE_PAYMENT_METHODS[payment.method], randsExact(payment.amount_cents), payment.reference].filter(Boolean).join(" | "),
      ] })),
    ],
    signatures: true,
  });
}
