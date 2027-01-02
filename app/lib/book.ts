// The arranged abstract book renderer. Pure: it takes the chair's arrangement
// (BookRenderData from books.renderData) and returns one self-contained,
// print-ready HTML document. It imports nothing server-only. Titles and body
// sections are already sanitized HTML (em/sup/sub only) and are placed verbatim;
// plain-text fields are escaped.
//
// Pagination, the table of contents page numbers, running headers, and page
// numbers are handled by Paged.js in the browser. Browser Rendering runs this
// same HTML to produce the stored PDF (see book-pdf.server.ts).

import type { BookAffiliation, BookAuthor, BookRenderData, BookRenderEntry } from "./data-access";
import { coverArt, pageMark, printBaseStyles } from "./cover";
import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { pagedContent } from "@dustinedwards/site-runtime/print-pdf";
import { PAGED_JS_SCRIPTS } from "./paged";
import { isEmptyRichText } from "capsomer/behavior/rich-text-field";
import { joinParts } from "./format";
import { PRESENTATION_TYPE_LABELS } from "./vocab";
import { dateRange } from "./meeting-display";

function authorLine(authors: BookAuthor[]): string {
  return authors
    .map((author) => {
      const name = escapeHtml(`${author.firstName} ${author.lastName}`.trim());
      const nameHtml = author.isPresenting ? `<strong>${name}</strong>` : name;
      const ordinals =
        author.affiliationOrdinals.length > 0
          ? `<sup>${author.affiliationOrdinals.join(",")}</sup>`
          : "";
      const corresponding = author.isCorresponding ? "<sup>*</sup>" : "";
      return `${nameHtml}${ordinals}${corresponding}`;
    })
    .join(", ");
}

function affiliationsBlock(affiliations: BookAffiliation[]): string {
  if (affiliations.length === 0) return "";
  const items = affiliations
    .map(
      (a) =>
        `<p class="affiliation"><sup>${a.ordinal}</sup> ${escapeHtml(
          joinParts([a.department, a.institution, a.city, a.region, a.country]),
        )}</p>`,
    )
    .join("");
  return `<div class="affiliations">${items}</div>`;
}

type BookBodyFields = {
  background: string | null;
  methods: string | null;
  results: string | null;
  conclusions: string | null;
  bodyText: string | null;
};

function bodyBlock(abstract: BookBodyFields): string {
  const sections: Array<[string, string | null]> = [
    ["Background", abstract.background],
    ["Methods", abstract.methods],
    ["Results", abstract.results],
    ["Conclusions", abstract.conclusions],
  ];
  const filled = sections.filter(([, html]) => html && !isEmptyRichText(html));
  if (filled.length > 0) {
    return filled
      .map(
        ([label, html]) =>
          `<div class="section"><h4 class="section-heading">${label}</h4><div class="section-body">${html}</div></div>`,
      )
      .join("");
  }
  if (abstract.bodyText && !isEmptyRichText(abstract.bodyText)) {
    return `<div class="section-body">${abstract.bodyText}</div>`;
  }
  return "";
}

function arrangedCover(data: BookRenderData): string {
  return coverArt({
    meetingName: data.edition.name,
    dates: dateRange(data.edition.meetingStartsAt, data.edition.meetingEndsAt),
    venueName: data.edition.venueName,
    city: data.edition.city,
    title: "Abstract Book",
  });
}

function arrangedEntryArticle(entry: BookRenderEntry, anchorId: string): string {
  const code = entry.code ? `<span class="abstract-number">${escapeHtml(entry.code)}</span> ` : "";
  const presentation = entry.presentationType
    ? `<span class="presentation">${PRESENTATION_TYPE_LABELS[entry.presentationType]}</span>`
    : "";
  return `<article class="abstract" id="${anchorId}">
  <header class="abstract-header">
    <h3 class="abstract-title">${code}${entry.title}${presentation}</h3>
    <p class="author-line">${authorLine(entry.authors)}</p>
    ${affiliationsBlock(entry.affiliations)}
  </header>
  <div class="abstract-body">${bodyBlock(entry)}</div>
</article>`;
}

// TOC lists sections only. Page numbers resolve at render via Paged.js
// target-counter against each section heading id; the code range is the nicety. The dot leader is an element of its own:
// neither Chromium nor Paged.js knows leader(), and it would void the whole `content` declaration.
function arrangedTableOfContents(data: BookRenderData): string {
  const items = data.sections
    .map(
      (section) =>
        `<li class="book-toc-entry"><a href="#section-${section.id}"><span class="book-toc-title">${escapeHtml(
          section.title,
        )}</span>${
          section.codeRange
            ? `<span class="book-toc-range"> ${escapeHtml(section.codeRange)}</span>`
            : ""
        }<span class="book-toc-leader"></span></a></li>`,
    )
    .join("");
  return `<nav class="toc" aria-label="Contents">
  ${pageMark()}
  <h2 class="page-title">Contents</h2>
  <ul class="book-toc-list">${items}</ul>
</nav>`;
}

function arrangedBody(data: BookRenderData): string {
  const sections = data.sections
    .map(
      (section) =>
        `<section class="book-section"><h2 class="book-section-heading" id="section-${section.id}">${escapeHtml(
          section.title,
        )}</h2>${section.entries
          .map((entry, i) => arrangedEntryArticle(entry, `entry-${section.id}-${i}`))
          .join("")}</section>`,
    )
    .join("");
  return `<section class="abstracts">${sections}</section>`;
}

function arrangedIndex(data: BookRenderData): string {
  if (data.authorIndex.length === 0) return "";
  const items = data.authorIndex
    .map(
      (entry) =>
        `<li class="index-entry"><span class="index-name">${escapeHtml(entry.name)}</span> <span class="index-numbers">${entry.codes
          .map((c) => escapeHtml(c))
          .join(", ")}</span></li>`,
    )
    .join("");
  return `<section class="author-index">
  <h2 class="page-title">Author Index</h2>
  <ul class="index-list">${items}</ul>
</section>`;
}

function arrangedPrintStyles(meetingName: string): string {
  return `
    ${printBaseStyles(meetingName)}
    html { font-family: "Source Serif 4", Georgia, "Times New Roman", serif; color: #111; }
    h1, h2, h3, h4 { font-family: "Source Serif 4", Georgia, "Times New Roman", serif; color: #111; }

    .book-note { padding-top: 12pt; font-size: 11pt; color: #555; }

    .page-title { font-family: "Source Serif 4", Georgia, "Times New Roman", serif; font-size: 18pt; border-bottom: 1px solid #ccc; padding-bottom: 4pt; margin: 0 0 12pt; }

    .book-toc-list { list-style: none; margin: 0; padding: 0; }
    .book-toc-entry { margin: 4pt 0; }
    .book-toc-entry a { text-decoration: none; color: #111; display: flex; align-items: baseline; gap: 4pt; }
    .book-toc-leader { flex: 1; min-width: 18pt; border-bottom: 1px dotted #999; }
    .book-toc-entry a::after { content: target-counter(attr(href), page); color: #444; font-variant-numeric: tabular-nums; }
    .book-toc-range { color: #555; font-variant-numeric: tabular-nums; white-space: nowrap; }

    .book-section { break-before: page; }
    .book-section-heading { font-size: 15pt; border-bottom: 2px solid #222; padding-bottom: 3pt; margin: 0 0 10pt; }

    /* An abstract stays whole: Paged.js ignores break-after when the break falls inside the text that follows, which
       left a title and its authors at the foot of one page. One longer than a page still flows on. */
    .abstract { margin: 0 0 14pt; break-inside: avoid; }
    .abstract-title { font-size: 12pt; margin: 0 0 3pt; }
    .abstract-number { color: #444; font-variant-numeric: tabular-nums; }
    .presentation {
      display: inline-block; margin-left: 6pt; padding: 0 5pt;
      font-family: Inter, Arial, sans-serif; font-size: 7.5pt; text-transform: uppercase;
      letter-spacing: 0.04em; color: #444; border: 1px solid #bbb; border-radius: 3px;
      vertical-align: middle;
    }
    .author-line { margin: 0 0 3pt; }
    .affiliations { margin: 0 0 6pt; font-size: 9pt; color: #333; }
    .affiliation { margin: 0; }
    .section { margin: 4pt 0; }
    .section-heading { font-size: 10pt; margin: 6pt 0 1pt; }
    .section-body { margin: 0; text-align: justify; }
    .abstract-body h4 { break-after: avoid; }

    .author-index { break-before: page; }
    .index-list { list-style: none; margin: 0; padding: 0; column-count: 2; column-gap: 12mm; }
    .index-entry { break-inside: avoid; margin: 1pt 0; font-size: 9.5pt; }
    .index-numbers { color: #555; }
  `;
}

export function renderArrangedBook(data: BookRenderData): string {
  const body =
    data.entryCount === 0
      ? `${arrangedCover(data)}
<section class="empty-book"><p class="book-note">No abstracts are included in this book yet.</p></section>`
      : `${arrangedCover(data)}${arrangedTableOfContents(data)}${arrangedBody(data)}${arrangedIndex(data)}`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(data.edition.name)} Abstract Book</title>
<style>${arrangedPrintStyles(data.edition.name)}</style>
</head>
<body>
${pagedContent(body)}
${PAGED_JS_SCRIPTS}
</body>
</html>`;
}
