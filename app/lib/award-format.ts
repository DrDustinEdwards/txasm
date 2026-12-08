/** "1981 to 2025" for an award's span of years, or the one year, or nothing. */
export function yearRange(first: string | null, last: string | null): string {
  if (!first || !last) return "";
  return first === last ? first : `${first} to ${last}`;
}

/** The decade a year label belongs to: "2025-26" and "2025" are both "2020s". */
export function decadeOf(year: string): string {
  const n = Number.parseInt(year, 10);
  return Number.isFinite(n) ? `${Math.floor(n / 10) * 10}s` : "Other years";
}
