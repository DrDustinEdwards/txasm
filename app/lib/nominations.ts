import { centralDay } from "./format";

/**
 * The nominations page says "Deadline: August 1" in its stored text, a date that comes round every year. A reader needs
 * the year, so the next August 1 on or after today (Central) is named: "Deadline: August 1, 2027". Text that already
 * names a year is left alone.
 */
export function withDeadlineYear(html: string, now: Date): string {
  const [year, month, day] = centralDay(now).split("-").map(Number) as [number, number, number];
  const next = month > 8 || (month === 8 && day > 1) ? year + 1 : year;
  return html.replace(/(Deadline:\s*August 1)(?!\d|st\b|\s*,?\s*\d{4})/gi, `$1, ${next}`);
}
