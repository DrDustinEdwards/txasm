// A single-purpose printed page (certificates, receipts, name badges) as a PDF download. The same Browser Rendering path
// as the abstract book and the program (book-pdf.server.ts); `?preview=1` returns the page's HTML instead, for the
// person who has the page open to check its layout without waiting for a render. Callers have already gated who asks.
import puppeteer from "@cloudflare/puppeteer";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { pagedPdf } from "@dustinedwards/site-runtime/print-pdf";

const safeName = (name: string) => name.replace(/[^\w .,()-]+/g, "").trim() || "document";

export async function printResponse(
  request: Request,
  env: Env,
  html: string,
  fileName: string,
  what: string,
): Promise<Response> {
  const url = new URL(request.url);
  if (url.searchParams.get("preview") === "1") {
    return new Response(html, {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
    });
  }
  let bytes: Uint8Array;
  try {
    bytes = await pagedPdf(puppeteer, env.BROWSER, html, { origin: url.origin, what });
  } catch (error) {
    // The detail can name internal addresses, so it goes to the log and the person gets a fixed message.
    logEvent("print_pdf_failed", { what, error: String(error) }, { level: "error" });
    throw new Response(
      `${what} could not be made. Try again, and tell the site's owner if it keeps failing.`,
      {
        status: 503,
      },
    );
  }
  return new Response(bytes.slice(), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${safeName(fileName)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
