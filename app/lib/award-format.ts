/** "1981 to 2025" for an award's span of years, or the one year, or nothing. */
export function yearRange(first: string | null, last: string | null): string {
  if (!first || !last) return "";
  return first === last ? first : `${first} to ${last}`;
}
