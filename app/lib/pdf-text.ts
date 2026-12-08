// What the PDF viewer knows about a document's text, kept apart from the browser code (app/islands/pdf-viewer.ts)
// so it can be tested.

/**
 * Archive PDFs that are scans with no text layer at all (checked 2026-12-08 with pdftotext: zero characters on
 * every page), so a screen reader, search and copy find nothing in them. The viewer says so on their pages. Add a
 * slug here when a scan is loaded without OCR; remove it once a text version replaces the file. The viewer also
 * checks each page at run time, so a page with no text in any other document is called out as well.
 */
const SCANNED_DOCUMENTS: ReadonlySet<string> = new Set([
  "fall-1979-program",
  "fall-1981-program",
  "fall-1982-program",
  "fall-1983-program",
  "fall-1984-program",
  "fall-1991-newsletter",
  "fall-1991-program",
  "spring-1982-program",
  "spring-1983-program",
]);

export const isScannedDocument = (slug: string): boolean => SCANNED_DOCUMENTS.has(slug);

/** What Capsomer's viewer shows in its status and zoom readouts ("Page 3 of 43", "120%"), read back as numbers. */
export function parseViewer(
  status: string,
  zoom: string,
): { page: number; pages: number; scale: number } | null {
  const p = /^Page (\d+) of (\d+)$/.exec(status.trim());
  const z = /^(\d+)%$/.exec(zoom.trim());
  if (!p || !z) return null;
  return { page: Number(p[1]), pages: Number(p[2]), scale: Number(z[1]) / 100 };
}

/** Whether a page's text items hold anything a reader could read (whitespace and nothing do not count). */
export const pageHasText = (items: ReadonlyArray<string>): boolean =>
  items.some((s) => s.trim().length > 0);

export const pagesLabel = (n: number): string => `${n} ${n === 1 ? "page" : "pages"}`;

/** The message under the viewer for a page with no text. */
export const NO_TEXT_PAGE =
  "This page has no text that a screen reader can read or that you can select: it is a picture of a printed page.";
