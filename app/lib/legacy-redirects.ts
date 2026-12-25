import { redirectResponse } from "@dustinedwards/site-runtime/http";
import { redirectStatus } from "@dustinedwards/site-runtime/url";
import { PAGES } from "./page-names";

// Where an address on the old WordPress txasm.org goes on this site, so a link, a bookmark or a search result from
// before the cutover still lands on the same thing. Pure and rule-based: a meeting's program, abstract book and
// newsletter share one pattern, so a new meeting needs no entry here. An address with no match returns null (a 404).

const SEASON = "(spring|fall)-(\\d{4})";

// The old site kept its pages under a /txasm prefix (the germomics.com days), so the prefix is dropped from any address.
const PREFIX = /^\/txasm(?=\/|$)/;

const RULES: ReadonlyArray<readonly [RegExp, (m: RegExpMatchArray) => string]> = [
  [new RegExp(`^/${SEASON}-program$`), (m) => `/archive/programs/${m[1]}-${m[2]}-program`],
  [
    new RegExp(`^/${SEASON}-abstracts$`),
    (m) => `/archive/abstract-books/${m[1]}-${m[2]}-abstract-book`,
  ],
  [new RegExp(`^/${SEASON}-newsletter$`), (m) => `/newsletters/${m[1]}-${m[2]}-newsletter`],
  // The old pages for past meetings' registration and visitors were about one meeting's logistics (/registration is a page here).
  [new RegExp(`^/${SEASON}-meeting-information$`), () => "/meetings"],
  [new RegExp(`^/registration-\\d{4}-(spring|fall)$`), () => "/meetings"],
  [/^\/programs$/, () => "/meetings?has=program"],
  // WordPress's machine addresses.
  [/^\/feed$/, () => "/rss.xml"],
  [/^\/(wp-sitemap|sitemap_index)\.xml$/, () => "/sitemap.xml"],
  // The archive's parent, which has no page of its own: the Meetings page is its hub.
  [/^\/archive$/, () => "/meetings"],
  [/^\/([a-z-]+-award)$/, (m) => `/awards/${m[1]}`],
  // Old uploads that were never documents here: the sponsorship levels belong to the sponsorship page, and the
  // announcement and the visitor permits were about one meeting's logistics, so they go to the meetings page.
  [/^\/wp-content\/uploads\/\d{4}\/\d{2}\/txasm-sponsorship-levels\.pdf$/, () => "/sponsorship"],
  [
    /^\/wp-content\/uploads\/\d{4}\/\d{2}\/(txasm-[a-z]+-\d{4}-announcement|visitor-permit-[a-z-]+)\.pdf$/,
    () => "/meetings",
  ],
  // A PDF linked straight from the old uploads folder, named Season-Year-Kind-Texas-Branch-ASM[-suffix].pdf.
  [
    /^\/wp-content\/uploads\/\d{4}\/\d{2}\/(spring|fall)-(\d{4})-(program|abstracts|newsletter)-[^/]*\.pdf$/,
    (m) => `/documents/${m[1]}-${m[2]}-${m[3] === "abstracts" ? "abstract-book" : m[3]}/inline`,
  ],
];

// The Fall 1991 "newsletter" is a second scan of that meeting's program, filed wrongly: its addresses go to the program.
const RETIRED: ReadonlyMap<string, string> = new Map([
  ["/newsletters/fall-1991-newsletter", "/archive/programs/fall-1991-program"],
  ["/documents/fall-1991-newsletter/inline", "/documents/fall-1991-program/inline"],
  ["/documents/fall-1991-newsletter/download", "/documents/fall-1991-program/download"],
]);

export function legacyRedirect(pathname: string): string | null {
  const lower = pathname.toLowerCase();
  const path = lower.replace(PREFIX, "").replace(/(?<=.)\/$/, "") || "/";
  for (const [pattern, to] of RULES) {
    const match = path.match(pattern);
    if (match) {
      const target = to(match);
      return RETIRED.get(target) ?? target;
    }
  }
  const retired = RETIRED.get(path);
  if (retired) return retired;
  // No rule, but under the old prefix: the same path here ("/txasm/awards" is /awards). Never "//host".
  return PREFIX.test(lower) ? path.replace(/^\/+/, "/") : null;
}

/** The slug when an old address is an award page ("/thomas-s-matney-award"), so the caller can check it exists. */
export function awardSlugOf(pathname: string): string | null {
  return legacyRedirect(pathname)?.match(/^\/awards\/([a-z-]+)$/)?.[1] ?? null;
}

/** A permanent move to `to`, an absolute address with the request's query kept (the platform reads Location as a full address and fails on a bare path). A move is permanent, so a day's cache is fair. */
function moved(request: Request, to: string): Response {
  const url = new URL(request.url);
  const location = new URL(to, url);
  if (!location.search) location.search = url.search;
  return redirectResponse(location.href, redirectStatus(request.method), {
    "Cache-Control": "public, max-age=86400",
  });
}

/** The permanent redirect for an old address, or null when it has no new counterpart. */
export function legacyRedirectResponse(request: Request): Response | null {
  const to = legacyRedirect(new URL(request.url).pathname);
  return to ? moved(request, to) : null;
}

// The public paths that are all lowercase, so a capitalized address is the same page under a second URL: each named page,
// and the hubs whose own pages are lowercase too. /abstracts is no such hub: an abstract's id follows it.
const PAGE_PATHS: ReadonlySet<string> = new Set(Object.values(PAGES).map((page) => page.path));
const LOWERCASE_HUBS = new Set([
  "meetings",
  "awards",
  "newsletters",
  "history",
  "archives",
  "archive",
]);

/**
 * The move to take before the platform's own trailing-slash redirect, so an old address takes one hop and not two
 * ("/fall-2026-abstracts/" is not "/fall-2026-abstracts" and then the archive page), and a capitalized hub address
 * ("/Meetings") goes to its lowercase one. Null leaves the request to the platform. Only a path of up to three segments
 * is lowercased: a longer one may end in an identifier whose case matters.
 */
export function earlyRedirect(request: Request): Response | null {
  const to = earlyTarget(new URL(request.url).pathname);
  return to ? moved(request, to) : null;
}

function earlyTarget(pathname: string): string | null {
  const retired = RETIRED.get(pathname.toLowerCase().replace(/(?<=.)\/$/, ""));
  if (retired) return retired;
  if (pathname.length > 1 && pathname.endsWith("/")) {
    const moved = legacyRedirect(pathname);
    if (moved) return moved;
  }
  const lower = pathname.toLowerCase();
  if (pathname === lower) return null;
  const path = lower.replace(/(?<=.)\/$/, "");
  const segments = path.split("/").slice(1);
  const known = PAGE_PATHS.has(path) || (segments.length <= 3 && LOWERCASE_HUBS.has(segments[0]!));
  return known ? path : null;
}
