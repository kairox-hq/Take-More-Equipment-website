"use client";

import type { PriceSticker } from "@/lib/price-stickers";
import PrintButton from "./PrintButton";

function saveSticker(code: string, lines: string[]) {
  // 50 × 30 mm at the usual 203 dots per inch.
  const canvas = document.createElement("canvas");
  canvas.width = 400;
  canvas.height = 240;
  const context = canvas.getContext("2d");
  if (!context) return;

  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "black";
  context.textBaseline = "middle";
  lines.forEach((line, index) => {
    context.font = index === 0 ? "bold 27px Arial" : "27px Arial";
    context.fillText(line, 23, 63 + index * 57, 354);
  });

  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = `${code}.png`;
  link.click();
}

export default function PriceStickers({ stickers, backHref, unitLabelsHref, pdfHref }: {
  stickers: PriceSticker[];
  backHref: string;
  unitLabelsHref: string;
  pdfHref: string;
}) {
  return <>
    <style>{`
      @page { size: 50mm 30mm; margin: 0; }
      @media print {
        html, body { margin: 0; background: white; }
        .stock-sticker { width: 50mm; height: 30mm; padding: 3mm; border: 0;
          display: flex; flex-direction: column; justify-content: center; gap: 2mm;
          font: 8pt/1.2 Arial, sans-serif; overflow-wrap: anywhere;
          break-inside: avoid; break-after: page;
          box-sizing: border-box;
        }
        .stock-sticker:last-child { break-after: auto; }
      }
    `}</style>
    <header className="print:hidden border-b border-black/10 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <a href={backHref} className="underline">Back to the listing</a>
        <div className="flex flex-wrap items-center gap-4">
          <a href={unitLabelsHref} className="underline">Unit labels</a>
          {stickers.length > 0 && <>
            <a href={pdfHref} className="underline">Download PDF</a>
            <PrintButton />
          </>}
        </div>
      </div>
      <h1 className="mt-4 font-medium">Price stickers</h1>
      <p className="text-sm text-black/65">Print at 50 × 30 mm and 100% scale. For a label app, download the PDF or save a PNG.</p>
    </header>
    <main className="mx-auto flex max-w-md flex-col gap-4 p-4 print:block print:max-w-none print:p-0">
      {stickers.length === 0 && <p className="text-sm print:hidden">No unit labels to print.</p>}
      {stickers.map(({ code, lines }) => {
        return <article key={code} className="stock-sticker rounded-lg border border-black/20 p-4 text-sm print:rounded-none">
          <p className="font-bold">{lines[0]}</p>
          <p>{lines[1]}</p>
          <p>{lines[2]}</p>
          <button type="button" onClick={() => saveSticker(code, lines)}
            aria-label={`Save PNG for ${code}`} className="print:hidden mt-2 rounded border border-black/20 px-3 py-1.5 text-xs hover:bg-black hover:text-white">
            Save PNG
          </button>
        </article>;
      })}
    </main>
  </>;
}
