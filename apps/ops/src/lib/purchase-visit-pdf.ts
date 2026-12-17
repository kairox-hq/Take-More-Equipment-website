import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { randsExact } from "@takemore/core";
import {
  purchaseDate, purchaseLineReference, PURCHASE_PAYMENT_METHODS,
  type VisitPurchaseFormSnapshot,
} from "./purchase-types";

const size: [number, number] = [595.28, 841.89];
const left = 40;
const width = 519;
const black = rgb(0.08, 0.08, 0.08);
const rule = rgb(0.22, 0.22, 0.22);
const insets = 5;
const baseline = 9.2;

const declaration =
  "SELLER DECLARATION: I own the listed goods or am authorised to sell them. The information supplied is true. " +
  "I have disclosed known finance, ownership claims and restrictions above. This agreement includes the attached " +
  "item sheets. I acknowledge only the amount recorded as paid.";

type Note = { label: string; value: string };
type Item = VisitPurchaseFormSnapshot["items"][number];

function createWriter(pdf: PDFDocument, regular: PDFFont, bold: PDFFont, extended: PDFFont, form: VisitPurchaseFormSnapshot) {
  const glyphs = new Set(regular.getCharacterSet());
  const extraGlyphs = new Set(extended.getCharacterSet());
  const notes: Note[] = [];

  function hasGlyphs(text: string, supported: Set<number>) {
    return Array.from(text).every(char => supported.has(char.codePointAt(0) ?? 0));
  }

  function clean(text: string) {
    return text.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\t\u00a0\u202f]/g, " ").split("\n")
      .map(line => hasGlyphs(line, extraGlyphs) || hasGlyphs(line, glyphs) ? line : "Enter as recorded in OPS")
      .join("\n");
  }

  function chooseFont(text: string, preferred: PDFFont) {
    return hasGlyphs(text, glyphs) ? preferred : extended;
  }

  function textWidth(text: string, font: PDFFont, pt: number) {
    return chooseFont(text, font).widthOfTextAtSize(text, pt);
  }

  function wrap(value: string, font: PDFFont, pt: number, maxWidth: number) {
    if (!value.trim()) return [];
    const lines: string[] = [];
    for (const paragraph of clean(value).split(/\r?\n/)) {
      let line = "";
      for (const word of paragraph.trim().split(/\s+/)) {
        const candidate = line ? `${line} ${word}` : word;
        if (textWidth(candidate, font, pt) <= maxWidth) {
          line = candidate;
          continue;
        }
        if (line) lines.push(line);
        line = "";
        for (const char of word) {
          if (textWidth(line + char, font, pt) > maxWidth) {
            lines.push(line);
            line = "";
          }
          line += char;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  function text(page: PDFPage, value: string, x: number, top: number, pt = 8.5, heavy = false) {
    if (!value) return;
    const printable = clean(value).replaceAll("\n", " ");
    page.drawText(printable, { x, y: size[1] - top - pt, font: chooseFont(printable, heavy ? bold : regular), size: pt, color: black });
  }

  function box(page: PDFPage, x: number, top: number, w: number, h: number) {
    page.drawRectangle({ x, y: size[1] - top - h, width: w, height: h, borderWidth: 0.55, borderColor: rule });
  }

  function lines(page: PDFPage, value: string, x: number, top: number, maxWidth: number, pt = 8.5) {
    const wrapped = wrap(value, regular, pt, maxWidth);
    wrapped.forEach((line, index) => text(page, line, x, top + index * (pt + 2), pt));
    return wrapped.length;
  }

  function fitted(page: PDFPage, value: string, x: number, top: number, w: number, h: number, title: string) {
    const wrapped = wrap(value, regular, 8.2, w);
    const capacity = Math.max(1, Math.floor(h / baseline));
    if (wrapped.length > capacity) {
      notes.push({ label: title, value });
      wrapped.splice(capacity - 1, wrapped.length, "See attached details");
    }
    wrapped.forEach((line, index) => text(page, line, x, top + index * baseline, 8.2));
  }

  function field(page: PDFPage, x: number, top: number, w: number, h: number, label: string, value = "") {
    box(page, x, top, w, h);
    text(page, label, x + insets, top + 4, 8.15);
    fitted(page, value, x + insets, top + 14, w - 2 * insets, h - 16, label);
  }

  function noteField(page: PDFPage, label: string, value: string, top: number, h: number) {
    text(page, label, left + insets, top, 8.15);
    const offset = regular.widthOfTextAtSize(label, 8.15) + 10;
    fitted(page, value, left + offset, top, width - offset - insets, h, label);
  }

  function header(title: string) {
    const page = pdf.addPage(size);
    text(page, "TAKE MORE EQUIPMENT", left + insets, 29, 17, true);
    text(page, form.letterhead.legal_name, left + insets, 51, 8.6);
    text(page, `Registration no. ${form.letterhead.registration_number}   Telephone: ${form.letterhead.telephone}`, left + insets, 64, 8.6);
    text(page, form.letterhead.physical_address, left + insets, 77, 8.6);
    text(page, title, left + insets, 90, 12, true);
    return page;
  }

  function signatures(page: PDFPage, top: number, showCopy: boolean) {
    const half = width / 2;
    box(page, left, top, half, 44);
    box(page, left + half, top, half, 44);
    box(page, left, top + 44, half, 17);
    box(page, left + half, top + 44, half, 17);
    text(page, "Seller signature: ______________________", left + insets, top + 48);
    text(page, "Take More staff signature: ______________________", left + half + insets, top + 48);
    field(page, left, top + 61, half, 26, "Signed date / time", purchaseDate(form.visit_details.signed_at ?? null));
    box(page, left + half, top + 61, half, 26);
    if (showCopy) text(page, `Seller received copy: ${checked(form.visit_details.seller_received_copy)} Yes`, left + half + insets, top + 67);
  }

  function table(page: PDFPage, top: number, items: Item[], slots: number, rowHeight: number, blankStart?: number) {
    const columns = [28, 283, 34, 82, 92];
    const headings = ["No.", "Description / make / model / serial or identifying marks", "Qty", "Condition", "Price (R)"];
    let x = left;
    headings.forEach((heading, index) => {
      box(page, x, top, columns[index], 23);
      text(page, heading, x + insets, top + 6, 8);
      x += columns[index];
    });
    for (let slot = 0; slot < slots; slot++) {
      const item = items[slot];
      const reference = item ? purchaseLineReference(form.number, item.line_number) : "";
      const values = item ? [
        String(item.line_number).padStart(2, "0"),
        `${item.description}\n${[item.brand, item.model, item.identifying_features].filter(Boolean).join(" / ")}\n${reference}  |  Stock ${item.stock_code}${item.paper_item_number ? `  |  Paper ${item.paper_item_number}` : ""}`,
        String(item.quantity),
        item.condition,
        item.price_cents === null ? "" : randsExact(item.price_cents),
      ] : [
        blankStart === undefined ? "" : String(blankStart + slot - items.length).padStart(2, "0"),
        "", "", "", "",
      ];
      x = left;
      const y = top + 23 + slot * rowHeight;
      for (let col = 0; col < columns.length; col++) {
        const w = columns[col];
        box(page, x, y, w, rowHeight);
        fitted(page, values[col], x + insets, y + 5, w - 2 * insets, rowHeight - 8, `${reference} / ${headings[col]}`);
        x += w;
      }
    }
    return top + 23 + slots * rowHeight;
  }

  return { text, lines, wrap, field, noteField, header, signatures, table, notes, regular };
}

function checked(value: boolean | undefined) {
  return value ? "[X]" : "[ ]";
}

export async function renderVisitPurchasePdf(form: VisitPurchaseFormSnapshot, revision: number) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Goods Purchase Agreement & Receipt ${form.number}`);
  pdf.setAuthor("Take More Equipment");
  pdf.registerFontkit(fontkit);
  const extended = await pdf.embedFont(
    await readFile(join(process.cwd(), "src/lib/fonts/NotoSans-Regular.ttf")), { subset: true }
  );
  const writer = createWriter(
    pdf, await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold), extended, form
  );
  const { text, lines, field, noteField, header, signatures, table, notes } = writer;
  const { seller, visit_details: visit } = form;
  const goodsSheets = Math.ceil(Math.max(0, form.items.length - 2) / 9);
  const price = (value: number) => randsExact(value);
  const first = header("GOODS PURCHASE AGREEMENT & RECEIPT");
  const half = width / 2;
  const wide = 303;
  field(first, left, 106, wide, 28, "Purchase reference",
    form.paper_reference ? `${form.number}   |   Paper ref. ${form.paper_reference}` : form.number);
  field(first, left + wide, 106, width - wide, 28, "Extra item sheets", String(goodsSheets));
  field(first, left, 134, wide, 28, "Purchase date / time (SAST)", purchaseDate(form.purchased_at));
  field(first, left + wide, 134, width - wide, 28, "Staff name", form.staff_name);

  text(first, "SELLER & IDENTITY CHECK", left + insets, 168, 10, true);
  field(first, left, 182, width, 27, "Full legal names", seller.full_name);
  field(first, left, 209, half, 27, "ID / passport no.", seller.document_number);
  field(first, left + half, 209, half, 27, "Telephone", seller.telephone);
  field(first, left, 236, width, 33, "Physical address", seller.address);
  const verification = form.identity_check;
  field(first, left, 269, width, 27, "Original checked", [
    `${checked(verification === "original_id")} ID card/book`,
    `${checked(verification === "original_passport")} Passport`,
    `${checked(verification === "other")} Other${visit.identity_other ? `  ${visit.identity_other}` : ""}`,
    verification === "historical_record" ? "Recorded from historic paperwork" : "",
  ].filter(Boolean).join("   "));
  const third = width / 3;
  field(first, left, 296, third, 27, "Identity matched",
    `${checked(visit.identity_matched)} Yes${visit.identity_matched === false ? "  (No)" : ""}`);
  field(first, left + third, 296, third, 27, "ID copy retained", `${checked(form.id_copy_retained)} Yes`);
  field(first, left + third * 2, 296, third, 27, "Checked by", visit.identity_checked_by);
  field(first, left, 323, width, 27, "Seller",
    `${checked(visit.seller_capacity === "owner")} Owner   ${checked(visit.seller_capacity === "representative")} Authorised representative (attach authority / owner details)`);
  field(first, left, 350, width, 35, "Source / ownership evidence / finance or third-party claims",
    [visit.authority_details && `Owner or authority: ${visit.authority_details}`, visit.ownership_notes].filter(Boolean).join("\n"));

  text(first, "GOODS - item reference = purchase reference + line number", left + insets, 391, 9.4, true);
  const mainTableEnd = table(first, 405, form.items.slice(0, 2), 2, 39, form.next_line_number);
  text(first, "Attach a continuation sheet for more items. Record serial numbers or other identifying features.", left + insets, mainTableEnd + 2, 7.6);
  text(first, "AGREED PRICE & PAYMENT", left + insets, 522, 9.9, true);
  field(first, left, 536, third, 28, "Total agreed (R)", price(form.price_cents));
  field(first, left + third, 536, third, 28, "Paid now (R)", price(form.paid_now_cents));
  field(first, left + third * 2, 536, third, 28, "Balance due (R)", price(form.balance_cents));
  field(first, left, 564, third + 40, 36, "Method / payment reference",
    form.payments.map(payment => [PURCHASE_PAYMENT_METHODS[payment.method], payment.reference].filter(Boolean).join(" / ")).join("\n"));
  field(first, left + third + 40, 564, third - 20, 36, "Payment date / time",
    form.payments.map(payment => purchaseDate(payment.paid_at)).join("\n"));
  field(first, left + third * 2 + 20, 564, third - 20, 36, "Balance due date", visit.balance_due_on);
  noteField(first, "Other agreed terms:", visit.agreed_terms ?? "", 605, 18);
  lines(first, declaration, left + insets, 625, width - 2 * insets, 7.7);
  signatures(first, 660, true);
  const privacy = "Identity and purchase details are collected for lawful purchase verification and record-keeping. " +
    "Records are retained securely for at least five years. Ask for the privacy notice or contact " +
    `${form.letterhead.telephone} about access, corrections or privacy concerns.`;
  lines(first, privacy, left + insets, 751, width - 2 * insets, 7.3);
  text(first, "Original: Take More     Duplicate: Seller     ID copy kept separately", left + insets, 778, 7.5);

  for (let index = 0; index < goodsSheets; index++) {
    const page = header("CONTINUATION - GOODS PURCHASED");
    field(page, left, 106, 368, 32, "Purchase reference", form.number);
    field(page, left + 368, 106, width - 368, 32, "Sheet number", String(index + 1));
    field(page, left, 138, width, 31, "Seller full names", seller.full_name);
    text(page, "Continue the main form item numbers. Do not restart at 01.", left + insets, 173);
    const start = 2 + index * 9;
    const end = table(page, 188, form.items.slice(start, start + 9), 9, 42.8);
    text(page, "Item reference = purchase reference + line number. Payment is recorded on the main form.", left + insets, end + 3, 7.7);
    signatures(page, end + 17, false);
    text(page, "Attach to the matching purchase form. Give the seller a matching copy.", left + insets, end + 109, 7.7);
  }

  if (notes.length) {
    text(first, "Additional details are attached to this agreement.", left + insets, 791, 7.5);
    let detailsPage: PDFPage;
    let top = 700;
    function openDetails() {
      detailsPage = header("CONTINUATION - PURCHASE DETAILS");
      text(detailsPage, `${form.number}   |   ${seller.full_name}`, left + insets, 111, 9, true);
      top = 134;
    }
    function finishDetails() {
      signatures(detailsPage, 690, false);
    }
    openDetails();
    for (const note of notes) {
      if (top > 644) { finishDetails(); openDetails(); }
      text(detailsPage!, note.label, left + insets, top, 9, true);
      top += 14;
      for (const line of writer.wrap(note.value, writer.regular, 8.5, width - 2 * insets)) {
        if (top > 674) {
          finishDetails();
          openDetails();
          text(detailsPage!, `${note.label} (continued)`, left + insets, top, 9, true);
          top += 14;
        }
        text(detailsPage!, line, left + insets, top);
        top += 11;
      }
      top += 8;
    }
    finishDetails();
  }

  const pages = pdf.getPages();
  pages.forEach((page, index) => text(
    page, `${form.number}   |   Revision ${revision}   |   Page ${index + 1} of ${pages.length}`, left + insets, 808, 7.5,
  ));
  return pdf.save();
}
