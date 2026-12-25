// A single-purpose printed page (certificates, receipts, name badges) as a PDF download. The same Browser Rendering path
// as the abstract book and the program (book-pdf.server.ts); `?preview=1` returns the page's HTML instead, for the
// person who has the page open to check its layout without waiting for a render. Callers have already gated who asks;
// `userId` is whose renders are counted.
import puppeteer from "@cloudflare/puppeteer";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { pagedPdf } from "@dustinedwards/site-runtime/print-pdf";
import { PAPER } from "./paper";
import { overLimit, RATES, TOO_MANY } from "./rate-limits.server";
import { bookPolicy } from "./security-headers";

const safeName = (name: string) => name.replace(/[^\w .,()-]+/g, "").trim() || "document";

/** A Paged.js document as a PDF on the site's paper: every printed document (this file's, the book, the program) renders here. */
export function paperPdf(
  env: Env,
  html: string,
  {
    pdfOptions,
    ...options
  }: { origin: string; what: string; pdfOptions?: Record<string, unknown> },
) {
  return pagedPdf(puppeteer, env.BROWSER, html, {
    ...options,
    pdfOptions: { format: PAPER.pdfFormat, ...pdfOptions },
  });
}

/**
 * What a page that must print at true size passes to Browser Rendering: the page's own @page size (preferCSSPageSize), no
 * scaling, no margin of the renderer's own, no header or footer, backgrounds on. The name badges use it.
 */
export const TRUE_SIZE_PDF_OPTIONS = {
  preferCSSPageSize: true,
  scale: 1,
  margin: { top: "0", right: "0", bottom: "0", left: "0" },
  displayHeaderFooter: false,
  printBackground: true,
} as const;

export async function printResponse(
  request: Request,
  env: Env,
  userId: string,
  html: string,
  fileName: string,
  what: string,
  pdfOptions?: Record<string, unknown>,
): Promise<Response> {
  const url = new URL(request.url);
  if (url.searchParams.get("preview") === "1") {
    return new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        ...(await bookPolicy()),
      },
    });
  }
  if (await overLimit(env, `print:${userId}`, RATES.printPdf)) {
    throw new Response(TOO_MANY, { status: 429, headers: { "Retry-After": "600" } });
  }
  let bytes: Uint8Array;
  try {
    bytes = await paperPdf(env, html, { origin: url.origin, what, pdfOptions });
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
