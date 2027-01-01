// iCalendar files (RFC 5545) for a presenter's slot and for a meeting and its deadlines, so a phone or a mail app can
// add them with one tap. Times are written as UTC instants (the trailing Z), which every calendar shows in its own zone;
// a day with no time is an all-day event.
import { SITE_HOST } from "./site-meta";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import type { AbstractSlot } from "./data-access/program-model";
import { centralDay, deadlinePassed } from "./format";
import { placeLine, venueLine } from "./meeting-display";

export interface CalendarEvent {
  uid: string;
  title: string;
  day: string | null; // yyyy-mm-dd
  /** The last day of an all-day event longer than one, inclusive. */
  lastDay?: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  location: string;
  description: string;
  url: string;
}

// Text values escape backslash, semicolon, comma and newline, and hold no other control character but a tab (RFC 5545
// 3.3.11). A lone carriage return is a newline too: left in, it would end the content line for some readers.
function text(value: string): string {
  return (
    value
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r\n|\r|\n/g, "\\n")
      // oxlint-disable-next-line no-control-regex -- the characters TEXT may not hold
      .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
  );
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

// One VEVENT's lines, or null when the event has neither a time nor a day.
function eventLines(event: CalendarEvent, now: Date): string[] | null {
  const lines: string[] = [];
  if (event.startsAt) {
    lines.push(`DTSTART:${stamp(event.startsAt)}`);
    if (event.endsAt && event.endsAt > event.startsAt) lines.push(`DTEND:${stamp(event.endsAt)}`);
  } else if (event.day) {
    // An all-day DTEND is the day after the last one (RFC 5545 3.6.1: the end is not part of the event).
    const next = new Date(`${event.lastDay ?? event.day}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    lines.push(
      `DTSTART;VALUE=DATE:${dateOnly(event.day)}`,
      `DTEND;VALUE=DATE:${dateOnly(next.toISOString().slice(0, 10))}`,
    );
  } else {
    return null;
  }
  return [
    "BEGIN:VEVENT",
    `UID:${event.uid}`,
    `DTSTAMP:${stamp(now)}`,
    ...lines,
    `SUMMARY:${text(event.title)}`,
    ...(event.location ? [`LOCATION:${text(event.location)}`] : []),
    ...(event.description ? [`DESCRIPTION:${text(event.description)}`] : []),
    `URL:${event.url}`,
    "END:VEVENT",
  ];
}

/**
 * The .ics file for one event or several, or null when none has a time or a day. No METHOD: a published one must name an
 * ORGANIZER (RFC 5546 3.2.1), and this is a file to add, not a scheduling message.
 */
export function calendarFile(
  events: CalendarEvent | CalendarEvent[],
  now: Date = new Date(),
): string | null {
  const lines = [events].flat().flatMap((event) => eventLines(event, now) ?? []);
  if (lines.length === 0) return null;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${SITE_HOST}//Meeting Program//EN`,
    "CALSCALE:GREGORIAN",
    ...lines,
    "END:VCALENDAR",
  ]
    .map(fold)
    .join("\r\n")
    .concat("\r\n");
}

/**
 * A meeting as one all-day event over its days, then an event at the moment of each of its dates still ahead: abstracts
 * due, each early price's last day and time, and registration's close. Nothing for a meeting with no start date.
 */
export function meetingEvents(input: {
  editionId: string;
  meeting: {
    slug: string;
    name: string;
    venueName: string | null;
    venueAddress: string | null;
    city: string | null;
    meetingStartsAt: Date | null;
    meetingEndsAt: Date | null;
    submissionDeadline: Date | null;
    registrationClosesAt: Date | null;
    fees: { early: string | null; earlyUntil: Date | null }[];
  };
  origin: string;
  now?: Date;
}): CalendarEvent[] {
  const { meeting, editionId, now = new Date() } = input;
  if (!meeting.meetingStartsAt) return [];
  const url = `${input.origin}/meetings/${meeting.slug}`;
  const host = new URL(input.origin).host;
  const event = (key: string, title: string) => ({
    uid: `meeting-${editionId}${key}@${host}`,
    title,
    day: null,
    startsAt: null,
    endsAt: null,
    location: "",
    description: url,
    url,
  });
  // Numbered over every early date, passed or not, so a date keeps its UID when an earlier one goes by.
  const early = [
    ...new Set(meeting.fees.flatMap((f) => (f.early && f.earlyUntil ? [+f.earlyUntil] : []))),
  ].sort((a, b) => a - b);
  const dates: [key: string, title: string, at: Date | number | null][] = [
    ["-abstracts-due", "Abstract Submission Deadline", meeting.submissionDeadline],
    ...early.map((at, i): [string, string, number] => [
      `-early-${i + 1}`,
      "Early Registration Ends",
      at,
    ]),
    ["-registration-closes", "Registration Closes", meeting.registrationClosesAt],
  ];
  return [
    {
      ...event("", meeting.name),
      day: centralDay(meeting.meetingStartsAt),
      lastDay: centralDay(meeting.meetingEndsAt ?? meeting.meetingStartsAt),
      location: placeLine(meeting),
    },
    ...dates.flatMap(([key, title, at]) =>
      at && !deadlinePassed(at, now)
        ? [{ ...event(key, `${title}: ${meeting.name}`), startsAt: new Date(at) }]
        : [],
    ),
  ];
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
