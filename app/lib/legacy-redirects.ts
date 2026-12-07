// Where an address on the old WordPress txasm.org goes on this site, so a link, a bookmark or a search result from
// before the cutover still lands on the same thing. Pure and rule-based: a meeting's program, abstract book and
// newsletter share one pattern, so a new meeting needs no entry here. An address with no match returns null (a 404).

const SEASON = "(spring|fall)-(\\d{4})";

// The old site kept some pages under a /txasm prefix (the germomics.com days); both forms reach the same page.
const PREFIX = /^\/txasm(?=\/)/;

const RULES: ReadonlyArray<readonly [RegExp, (m: RegExpMatchArray) => string]> = [
  [new RegExp(`^/${SEASON}-program$`), (m) => `/archive/programs/${m[1]}-${m[2]}-program`],
  [
    new RegExp(`^/${SEASON}-abstracts$`),
    (m) => `/archive/abstract-books/${m[1]}-${m[2]}-abstract-book`,
  ],
  [new RegExp(`^/${SEASON}-newsletter$`), (m) => `/newsletters/${m[1]}-${m[2]}-newsletter`],
  // The old per-meeting registration and visitor pages were about one meeting's logistics.
  [new RegExp(`^/${SEASON}-meeting-information$`), () => "/meetings"],
  [new RegExp(`^/registration-\\d{4}-(spring|fall)$`), () => "/meetings"],
  [/^\/registration$/, () => "/meetings"],
  [/^\/programs$/, () => "/archive/programs"],
  [/^\/abstracts$/, () => "/archive/abstract-books"],
  [/^\/([a-z-]+-award)$/, (m) => `/awards/${m[1]}`],
  // A PDF linked straight from the old uploads folder, named Season-Year-Kind-Texas-Branch-ASM[-suffix].pdf.
  [
    /^\/wp-content\/uploads\/\d{4}\/\d{2}\/(spring|fall)-(\d{4})-(program|abstracts|newsletter)-[^/]*\.pdf$/,
    (m) => `/documents/${m[1]}-${m[2]}-${m[3] === "abstracts" ? "abstract-book" : m[3]}/inline`,
  ],
];

export function legacyRedirect(pathname: string): string | null {
  const path = pathname
    .toLowerCase()
    .replace(PREFIX, "")
    .replace(/(?<=.)\/$/, "");
  for (const [pattern, to] of RULES) {
    const match = path.match(pattern);
    if (match) return to(match);
  }
  return null;
}

/** The 301 for an old address, or null when it has no new counterpart. */
export function legacyRedirectResponse(pathname: string): Response | null {
  const to = legacyRedirect(pathname);
  return to ? new Response(null, { status: 301, headers: { Location: to } }) : null;
}
