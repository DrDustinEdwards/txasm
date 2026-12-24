// One iCalendar event (RFC 5545) for a presenter's slot, so a phone or a mail app can add it with one tap. Times are
// written as UTC instants (the trailing Z), which every calendar shows in its own zone; a slot with a day and no time is
// an all-day event on that day.
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import type { AbstractSlot } from "./data-access/program-model";
import { venueLine } from "./meeting-display";

export interface CalendarEvent {
  uid: string;
  title: string;
  day: string | null; // yyyy-mm-dd
  startsAt: Date | null;
  endsAt: Date | null;
  location: string;
  description: string;
  url: string;
}

// Text values escape backslash, semicolon, comma and newline (RFC 5545 3.3.11).
function text(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

// A content line is folded at 75 octets, each continuation starting with one space (RFC 5545 3.1).
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const width = new TextEncoder().encode(char).length;
    const limit = out.length === 0 ? 75 : 74;
    if (size + width > limit) {
      out.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += width;
  }
  out.push(current);
  return out.join("\r\n ");
}

const stamp = (date: Date) =>
  date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const dateOnly = (day: string) => day.replace(/-/g, "");

/** The .ics file for one event, or null when the slot has neither a time nor a day. */
export function calendarFile(event: CalendarEvent, now: Date = new Date()): string | null {
  const lines: string[] = [];
  if (event.startsAt) {
    lines.push(`DTSTART:${stamp(event.startsAt)}`);
    if (event.endsAt && event.endsAt > event.startsAt) lines.push(`DTEND:${stamp(event.endsAt)}`);
  } else if (event.day) {
    const next = new Date(`${event.day}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    lines.push(
      `DTSTART;VALUE=DATE:${dateOnly(event.day)}`,
      `DTEND;VALUE=DATE:${dateOnly(next.toISOString().slice(0, 10))}`,
    );
  } else {
    return null;
  }
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//txasm.org//Meeting Program//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.uid}`,
    `DTSTAMP:${stamp(now)}`,
    ...lines,
    `SUMMARY:${text(event.title)}`,
    ...(event.location ? [`LOCATION:${text(event.location)}`] : []),
    ...(event.description ? [`DESCRIPTION:${text(event.description)}`] : []),
    `URL:${event.url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .map(fold)
    .join("\r\n")
    .concat("\r\n");
}

/** The event for an abstract's slot: its title, the session and meeting, the room and venue, and a page about it. */
export function abstractEvent(input: {
  abstractId: string;
  title: string; // sanitized HTML
  slot: AbstractSlot;
  meeting: { name: string; venueName: string | null; city: string | null };
  origin: string;
  /** The page the event links to: the abstract's public page unless the caller has not published it yet. */
  path?: string;
}): CalendarEvent {
  const { slot, meeting } = input;
  const url = `${input.origin}${input.path ?? `/meetings/${slot.editionSlug}/abstracts/${input.abstractId}`}`;
  return {
    uid: `abstract-${input.abstractId}@${new URL(input.origin).host}`,
    title: htmlToText(input.title).trim() || "Abstract",
    day: slot.day,
    startsAt: slot.startsAt,
    endsAt: slot.ownTime ? null : slot.endsAt,
    location: [slot.location, venueLine(meeting.venueName, meeting.city)]
      .filter((part) => part && part.length > 0)
      .join(", "),
    description: `${slot.sessionTitle}, ${meeting.name}. ${url}`,
    url,
  };
}
