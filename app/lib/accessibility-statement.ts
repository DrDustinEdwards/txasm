import { accessibilityStatement } from "@drdustinedwards/site-helpers/accessibility";
import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { PAGES } from "./page-names";

// The statement is the network's shared text (Prelum); only the name, the contact page, the date and what is open
// are this site's. Two of its fixed sentences say more than has been done here, so they are replaced with what is
// true (the unit test fails if a Prelum update rewords them, so a stale claim cannot come back unnoticed). Its title and
// headings are in sentence case, where every heading on this site is in Title Case, so they are set in Title Case here
// until Prelum's own are.
const screenReaderClaim = (site: string) =>
  `${site} is built to be accessible and is tested with screen-reader and keyboard tools.`;
const tested = (site: string) =>
  `Pages on ${site} are checked with automated tools and by keyboard, but no one has yet tested them with a screen reader.`;
const HEADINGS: ReadonlyArray<readonly [string, string]> = [
  ["Measures we take", "Measures We Take"],
  ["Known limitations", "Known Limitations"],
  ["Tell us about a problem", "Tell Us About a Problem"],
];
const LIVE_CHECK_CLAIM =
  "A live accessibility check loads this site's public pages in a real browser and reports what it finds.";

const DATE = "2026-12-24";

// Counted on 2026-12-24 from the 93 published PDFs (pdfinfo, pdftotext, each file's catalog), leaving out the Fall 1991
// "newsletter" file, which is a second scan of that meeting's program. The counts carry their date, so a document
// added since does not make them wrong; count again (and see lib/pdf-text.ts) after loading a batch.
export const LIMITATIONS = [
  "No manual screen-reader test (NVDA, JAWS, or VoiceOver) has been done on this site, so how the pages sound is not confirmed. Forced colors (Windows High Contrast) and right-to-left text have not been tested here either.",
  "The counts below are of the 93 PDFs in the archive on December 24, 2026. Files added since have not been checked.",
  "Nine of them are scans with no text layer, so a screen reader finds nothing in them: the Fall 1979, Fall 1981, Fall 1982, Fall 1983, Fall 1984, Spring 1982, Spring 1983, and Fall 1991 programs, and the Eastern Pennsylvania Branch newsletter of November 1984. The viewer says so on their pages. If you need one of them in another form, tell us through the contact page.",
  "85 of them are not tagged, so a screen reader gets their text as one run, without headings, lists, or tables. The 8 tagged files are the Fall 1985 and Fall 2003 programs, the Fall 2024 program and abstract book, and the abstract books of Spring 2017, Fall 2018, Spring 2026, and Fall 2026. Only 4 declare their language, and 41 have no title in the file. We have not re-tagged them. The viewer's text layer follows each file's own text.",
  "The Spring 2023 program PDF has a damaged text layer, so much of it reads as meaningless characters. The older scans, from the 1960s to the 1980s, carry machine-read text with errors, the Fall 1985 program among them.",
  "The Fall 2017 abstract list gives titles and presenters only, because the printed book for that meeting has no abstract text.",
  "On the Trail map, host cities close together (around Dallas) have touch areas that overlap, so the table of cities beside the map is the reliable way to reach each one.",
];

const MEASURES = [
  "Pages were checked with the axe-core automated tool in light and dark themes, at 1280 and 320 pixels wide, on the public pages and on the signed-in and admin pages. The Trail map and the PDF viewer were also driven by keyboard.",
];

/** The statement as HTML, with the two over-claims replaced. */
export function statementHtml(site: string): {
  title: string;
  description: string;
  html: string;
  body: string;
} {
  const s = accessibilityStatement({
    siteName: site,
    contact: { href: "/contact", label: "the contact page" },
    date: DATE,
    // Built from Capsomer; links in running text are semibold in the link color (no link.css marks), WCAG 1.4.1 by weight.
    capsomer: true,
    links: "bold",
    measures: MEASURES,
    limitations: LIMITATIONS,
  });
  const fix = (text: string, escape: boolean) => {
    const h = (v: string) => (escape ? escapeHtml(v) : v);
    const fixed = text
      .replace(h(screenReaderClaim(site)), h(tested(site)))
      .replace(escape ? `<li>${h(LIVE_CHECK_CLAIM)}</li>` : `- ${LIVE_CHECK_CLAIM}\n`, "");
    return HEADINGS.reduce(
      (out, [from, to]) =>
        out.replace(
          escape ? `<h2>${from}</h2>` : `## ${from}\n`,
          escape ? `<h2>${to}</h2>` : `## ${to}\n`,
        ),
      fixed,
    );
  };
  return {
    ...s,
    title: PAGES.accessibility.name,
    html: fix(s.html, true),
    body: fix(s.body, false),
  };
}
