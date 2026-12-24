// The shell of every single-purpose printed page the site makes (certificates, receipts, name badges): one HTML document
// laid out by Paged.js, with the site's fonts and brand colors, that Browser Rendering turns into a PDF (print-pdf.server.ts).
// The abstract book and the program have their own shells (book.ts, program-book.ts) because they paginate a whole book.

import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { pagedContent } from "@dustinedwards/site-runtime/print-pdf";
import { coverFontFaces } from "./cover";
import { PAGED_JS_SCRIPTS } from "./paged";
import { sanitizeTitle } from "./richtext";
import { pageSize } from "./paper";

/** The branch's logo for the head of a printed document, from the site's own files. Give it a width in the page's CSS. */
export const PRINT_LOGO = '<img class="logo" src="/txasm-logo.svg" alt="" />';

/** One document on the site's paper (paper.ts), `landscape` for a certificate. */
export function printPage(input: {
  title: string;
  landscape?: boolean;
  css: string;
  body: string;
}): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(input.title)}</title>
<style>
${coverFontFaces()}
:root { --brand-blue: #002868; --brand-red: #a30e28; --text: #1a1a1a; --text-muted: #595959; color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; font-family: "Source Serif 4", Georgia, serif; color: var(--text); }
@page { size: ${pageSize(input.landscape)}; margin: 0; }
${input.css}
</style>
</head>
<body>
${pagedContent(input.body)}
${PAGED_JS_SCRIPTS}
</body>
</html>`;
}

// A word in braces in a certificate's wording: the place a recipient's own words go.
const PLACEHOLDER = /\{(\w+)\}/g;

/** The words a wording names in braces, each once, in the order written. */
export function placeholdersIn(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? ""))];
}

/** The text with the recipient's words put where the wording has {braces}; `word` writes each one. */
export const fillText = (
  text: string,
  values: Record<string, string>,
  word: (value: string, key: string) => string = (value) => value,
): string =>
  text.replace(PLACEHOLDER, (whole, key: string) =>
    Object.hasOwn(values, key) ? word(values[key] ?? "", key) : whole,
  );

/**
 * A line of text as HTML: escaped, with the recipient's words put where the wording has {braces}. An abstract's `title` is
 * stored as sanitized HTML and keeps its italics, superscripts and subscripts; every other word is escaped.
 */
export function fillWording(text: string, values: Record<string, string>): string {
  return fillText(escapeHtml(text), values, (value, key) =>
    (key === "title" ? sanitizeTitle : escapeHtml)(value),
  );
}
