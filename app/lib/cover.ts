// The shared book/program cover, one parameterized piece so the two can never drift (they differ by a title word). It
// takes primitives, not the book or program shapes, and is pure strings with no server imports.
//
// The art is drawn in points on a 595 x 842 box, the Texas flag cropped so the left edge passes through the star center,
// and fills the site's paper (paper.ts) edge to edge: the box is scaled to the paper's width and its top and bottom
// trimmed evenly. SVG fills and strokes use inline style because var() does not resolve in SVG presentation attributes.

import { PARENT_ORGANIZATION } from "./brand";
import { PRINT_LOGO, TEXAS_STATE_PATH } from "./brand-svg";
import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { escapeCssString } from "./format";
import { PAPER } from "./paper";

type CoverInput = {
  meetingName: string;
  dates: string | null;
  venueName: string | null;
  city: string | null;
  title: string;
};

export function coverArt({ meetingName, dates, venueName, city, title }: CoverInput): string {
  // The dates, the venue and the city, each on its own line as the printed programs set them; one that is not set leaves no gap.
  const facts = [dates, venueName, city]
    .flatMap((fact) => fact?.trim() || [])
    .map(
      (fact, line) =>
        `<text x="357.5" y="${336 + line * 24}" text-anchor="middle" font-family="'Source Serif 4'" font-size="16" style="fill:var(--text-muted)">${escapeHtml(
          fact,
        )}</text>`,
    )
    .join("\n  ");

  return `<section class="cover"><svg class="cover-art" viewBox="0 0 595 842" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
  <rect x="0" y="0" width="120" height="842" style="fill:var(--brand-blue)" />
  <rect x="120" y="0" width="475" height="421" style="fill:#fff" />
  <rect x="120" y="421" width="475" height="421" style="fill:var(--brand-red)" />
  <path style="fill:#fff" d="M 0,311 L 25.9,385.4 L 104.6,387 L 41.8,434.6 L 64.7,510 L 0,465 L -64.7,510 L -41.8,434.6 L -104.6,387 L -25.9,385.4 Z" />
  <text x="181.4" y="136" text-anchor="start" font-family="Inter" font-size="44" font-weight="600" letter-spacing="-0.44" style="fill:var(--brand-blue)">Texas</text>
  <svg x="318.8" y="94.7" width="53.3" height="50.6" viewBox="0 0 200 190"><path style="fill:var(--text-muted)" d="${TEXAS_STATE_PATH}" /></svg>
  <text x="388.8" y="136" text-anchor="start" font-family="Inter" font-size="44" font-weight="600" letter-spacing="-0.44" style="fill:var(--brand-red)">Branch</text>
  <text x="357.5" y="166" text-anchor="middle" font-family="Inter" font-size="13" font-weight="500" letter-spacing="2.86" style="fill:var(--text-muted)">${escapeHtml(PARENT_ORGANIZATION.toUpperCase())}</text>
  <line x1="240" y1="202" x2="475" y2="202" style="stroke:var(--text-muted);stroke-width:1" />
  <text x="357.5" y="264" text-anchor="middle" font-family="'Source Serif 4'" font-size="46" font-weight="600" style="fill:var(--brand-red)">${escapeHtml(
    title,
  )}</text>
  <text x="357.5" y="308" text-anchor="middle" font-family="'Source Serif 4'" font-size="23" style="fill:var(--text)">${escapeHtml(
    meetingName,
  )}</text>
  ${facts}
</svg></section>`;
}

/** The branch's mark at the top of the book's and the program's second page: the cover stays type and flag only. */
export const pageMark = (): string => `<p class="page-mark">${PRINT_LOGO}</p>`;

// The five self-hosted @font-face rules the cover and book depend on. Bundled
// woff2 under public/fonts, served same-origin, so the headless PDF has zero
// network font dependency. font-display: block so text never paints in a
// fallback face before the real font loads.
export function coverFontFaces(): string {
  return `
    @font-face { font-family: "Source Serif 4"; font-style: normal; font-weight: 400; font-display: block; src: url("/fonts/source-serif-4-latin-400.woff2") format("woff2"); }
    @font-face { font-family: "Source Serif 4"; font-style: normal; font-weight: 600; font-display: block; src: url("/fonts/source-serif-4-latin-600.woff2") format("woff2"); }
    @font-face { font-family: "Source Serif 4"; font-style: italic; font-weight: 400; font-display: block; src: url("/fonts/source-serif-4-latin-400-italic.woff2") format("woff2"); }
    @font-face { font-family: "Inter"; font-style: normal; font-weight: 500; font-display: block; src: url("/fonts/inter-latin-500.woff2") format("woff2"); }
    @font-face { font-family: "Inter"; font-style: normal; font-weight: 600; font-display: block; src: url("/fonts/inter-latin-600.woff2") format("woff2"); }
  `;
}

// Brand tokens (light, mirroring app.css) plus the full-bleed cover page. The
// print document does not load app.css, so the tokens the cover SVG reads are
// defined here. The cover is its own zero-margin page.
function coverStyles(): string {
  return `
    :root {
      --brand-blue: #002868;
      --brand-red: #a30e28;
      --text: #1a1a1a;
      --text-muted: #595959;
    }
    @page cover { margin: 0; @top-center { content: none } @bottom-center { content: none } }
    .cover { page: cover; break-after: page; }
    .cover svg.cover-art { display: block; width: ${PAPER.width}; height: ${PAPER.height}; }
    .page-mark { margin: 0 0 12pt; text-align: center; }
    .page-mark .logo { width: 120pt; }
  `;
}

// What the abstract book and the program share in their print CSS: the cover, the reset, the page with its running
// header (the meeting's name, none on the cover page) and page numbers. Each adds its own type and body rules.
export function printBaseStyles(meetingName: string): string {
  const header = escapeCssString(meetingName);
  return `
    ${coverFontFaces()}
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body { margin: 0; font-size: 10.5pt; line-height: 1.45; }
    sup { font-size: 0.7em; line-height: 0; }

    ${coverStyles()}

    @page {
      size: ${PAPER.css};
      margin: 20mm 18mm 18mm 18mm;
      @top-center { content: "${header}"; font-family: Inter, Arial, sans-serif; font-size: 8.5pt; color: #666; }
      @bottom-center { content: counter(page); font-family: Inter, Arial, sans-serif; font-size: 8.5pt; color: #666; }
    }
    @page :first { @top-center { content: none; } }
`;
}
