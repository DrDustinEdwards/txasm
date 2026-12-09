// Display helpers shared by routes and the print renderers. No data or server
// imports, so this is safe on both sides of the server/client boundary.

import { formatDate } from "capsomer/behavior/time";

// The one time zone of every meeting: Texas. Organizers type Central wall-clock time, D1 holds the UTC instant, and
// every page, book, export and email shows Central. An IANA name, so daylight saving is handled by Intl. Nothing else
// in the site names a zone: pass this to Capsomer's DateTimeField (timeZone), fromDateTimeLocal, formatDate (zone),
// dateRange (zone) and the schedule helpers.
export const MEETING_ZONE = "America/Chicago";

// How txasm shows a moment: "Nov 3, 2026, 11:59 PM CST" (Capsomer's formatDate, capsomer/behavior/time). The zone
// is named, as a deadline or a start is where it matters.
export const DATE_TIME = {
  style: "medium",
  time: true,
  zoneName: true,
  zone: MEETING_ZONE,
} as const;

// How txasm shows a deadline, a close or a cutoff: "March 1, 2027, 11:59 PM CST", the month spelled out and the zone
// named, so nobody reads a date as the end of the day in their own zone. Every deadline on a page uses this.
export function formatDeadline(at: Date | number | string | null | undefined): string | null {
  const day = formatDate(at, { style: "long", zone: MEETING_ZONE });
  const time = formatDate(at, { style: "time", zone: MEETING_ZONE, zoneName: true });
  return day && time ? `${day}, ${time}` : null;
}

// A calendar day in Central, no time ("Nov 3, 2026"): a membership end, an early-price cutoff, a count of days.
export const DATE_MEDIUM = { style: "medium", zone: MEETING_ZONE } as const;
// The meeting's dates, for dateRange.
export const DATE_RANGE = { zone: MEETING_ZONE } as const;

// A UTC instant's calendar day in Central, as YYYY-MM-DD (the CSV exports).
export function centralDay(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: MEETING_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  return parts;
}

export function joinParts(parts: Array<string | null>): string {
  return parts
    .map((p) => (p ? p.trim() : ""))
    .filter((p) => p.length > 0)
    .join(", ");
}

/** A row's secondary line: its facts joined by the middle dot every list uses, the empty ones left out. */
export function joinMeta(parts: Array<string | null | undefined | false>): string {
  return parts
    .map((p) => (p ? p.trim() : ""))
    .filter((p) => p.length > 0)
    .join(" · ");
}

// Escape a string for use inside a CSS string literal (a running header).
export function escapeCssString(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/</g, "\\3c ")
    .replace(/\s+/g, " ")
    .trim();
}
