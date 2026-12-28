// How a span of years reads on every page that shows one (awards, officers' terms, the Trail): an en dash between two
// years, "2023–2025", and a school year's own hyphen as the same dash, "2023–24". When an end is itself a school year, the
// two ends are joined by "to", "2011–12 to 2026–27", so no line carries two dashes that read alike.

const DASH = "–";

/** One year as text, a school year's hyphen turned to an en dash: "2023-24" reads "2023–24". */
export function formatYears(year: string | number): string {
  return String(year)
    .trim()
    .replace(/^(\d{4})\s*[-–]\s*(\d{2,4})$/, `$1${DASH}$2`);
}

/** A span of years, or the one year when both ends are the same, or "" when either is missing. */
export function yearRange(
  first: string | number | null | undefined,
  last: string | number | null | undefined,
): string {
  if (first === null || first === undefined || last === null || last === undefined) return "";
  const from = formatYears(first);
  const to = formatYears(last);
  if (!from || !to) return "";
  if (from === to) return from;
  return from.includes(DASH) || to.includes(DASH) ? `${from} to ${to}` : `${from}${DASH}${to}`;
}
