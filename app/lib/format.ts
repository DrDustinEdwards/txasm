// Display helpers shared by routes and the print renderers. No data or server
// imports, so this is safe on both sides of the server/client boundary.

import { formatDate } from "capsomer/behavior/time";

// The one time zone of every meeting: Texas. Organizers type Central wall-clock time, D1 holds the UTC instant, and
// every page, book, export and email shows Central. An IANA name, so daylight saving is handled by Intl. Nothing else
// in the site names a zone: pass this to Capsomer's DateTimeField (timeZone), fromDateTimeLocal, formatDate (zone),
// dateRange (zone) and the schedule helpers.
export const MEETING_ZONE = "America/Chicago";

// The zone as a label names it ("Central Time"), read from the zone itself so a label never names another one.
export const MEETING_ZONE_NAME =
  new Intl.DateTimeFormat("en-US", { timeZone: MEETING_ZONE, timeZoneName: "longGeneric" })
    .formatToParts(0)
    .find((part) => part.type === "timeZoneName")?.value ?? MEETING_ZONE;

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

// Whether a deadline has passed. A deadline is typed to the minute ("11:59 PM") and stored at the start of it, so it
// holds through that whole minute. The one rule for every deadline, close and cutoff, in the data layer and on pages.
export function deadlinePassed(deadline: Date | number, now: Date | number = Date.now()): boolean {
  const at = typeof deadline === "number" ? deadline : deadline.getTime();
  const time = typeof now === "number" ? now : now.getTime();
  return time >= at + 60_000;
}

// A calendar day in Central, no time ("Nov 3, 2026"): a membership end, an early-price cutoff, a count of days.
export const DATE_MEDIUM = { style: "medium", zone: MEETING_ZONE } as const;

/** What a generated PDF's panel says of when it was made, in Central like every other time on the site. */
export function pdfMadeWords(
  at: Date | string | number,
  toRefresh: string,
  abstracts?: number | null,
) {
  const made = `Made ${formatDate(at, DATE_TIME)}`;
  return {
    ready: typeof abstracts === "number" ? `${made}, ${abstracts} abstracts.` : `${made}.`,
    stale: `${made}, before the latest changes. ${toRefresh}`,
  };
}

// The time a list shows under a date, on its own line ("11:59 PM CST").
export const TIME_OF_DAY = {
  style: "time",
  zone: MEETING_ZONE,
  zoneName: true,
} as const;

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

/** A meeting date as its calendar day ("2026-10-15"): the day it is held in Central time, whatever hour is stored. */
export function meetingDay(value: Date | string | null): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : centralDay(date);
}

export function joinParts(parts: Array<string | null>): string {
  return parts
    .map((p) => (p ? p.trim() : ""))
    .filter((p) => p.length > 0)
    .join(", ");
}

/**
 * Names or schools printed with a slash between them ("Ana Ruiz/Ben Ode") read with a space on each side
 * ("Ana Ruiz / Ben Ode"). Only a slash with a letter on both sides is spaced: a number on either side ("1/2") is
 * left alone, and so is lowercase shorthand with a short word on each side ("w/o", "c/o", "and/or").
 */
export function spaceSlashes<T extends string | null | undefined>(text: T): T {
  return (text?.replace(
    /(\p{L}+)([.)]?)\s*\/\s*(?=(\p{L}+))/gu,
    (whole, before: string, mark: string, after: string) =>
      isShorthand(before, mark, after) ? whole : `${before}${mark} / `,
  ) ?? text) as T;
}

function isShorthand(before: string, mark: string, after: string): boolean {
  const short = (word: string) => word.length <= 3 && word === word.toLowerCase();
  return !mark && short(before) && short(after);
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

/** A signed-in name split for a form that asks for first and last name: the last word is the last name, the rest the
 * first ("Mary Ann Smith" is Mary Ann, Smith). One word is a first name only. The person corrects it on the form. */
export function splitName(name: string | null | undefined): {
  firstName: string;
  lastName: string;
} {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { firstName: words[0] ?? "", lastName: "" };
  return { firstName: words.slice(0, -1).join(" "), lastName: words.at(-1)! };
}
