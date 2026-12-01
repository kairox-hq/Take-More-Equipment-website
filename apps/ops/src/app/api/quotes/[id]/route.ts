import { NextResponse } from "next/server";
import { reportError } from "@takemore/observability";
import { invoiceFilename } from "@takemore/core";
import { getQuoteDocument } from "@/lib/quotes";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { currentStaff } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!await currentStaff()) return new NextResponse("Not signed in.", { status: 401 });
  const { id } = await params;
  try {
    const doc = await getQuoteDocument(id);
    if (!doc) return new NextResponse("No such issued quote.", { status: 404 });
    const pdf = await renderInvoicePdf(doc);
    const disposition = new URL(request.url).searchParams.get("download") === "1" ? "attachment" : "inline";
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${invoiceFilename(doc)}"`,
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  } catch (error) {
    reportError(error, { where: "api/quotes/render" });
    return new NextResponse("Could not render the quote.", { status: 500 });
  }
}
