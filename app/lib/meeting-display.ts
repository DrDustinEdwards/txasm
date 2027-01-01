// Display helpers for the meetings list and its abstract pages. Dates are Central, the zone of every meeting.
import { plural } from "@drdustinedwards/site-helpers/text";
import { MEETING_ZONE } from "./format";
import { SEASON_LABELS, meetingSlug, type Season } from "./vocab";

export function venueLine(venueName: string | null, city: string | null): string {
  return [venueName, city]
    .map((p) => (p ? p.trim() : ""))
    .filter((p) => p.length > 0)
    .join(", ");
}

/** A meeting's full place on one line: venue, street address and city, each that is set. */
export const placeLine = (meeting: {
  venueName: string | null;
  venueAddress: string | null;
  city: string | null;
}) => venueLine(meeting.venueName, [meeting.venueAddress, meeting.city].filter(Boolean).join(", "));

/** A map search for a venue's street address (Google's Maps URLs, no key), so a phone opens its directions. */
export const mapHref = (venueName: string | null, venueAddress: string, city: string | null) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(placeLine({ venueName, venueAddress, city }))}`;

/** Whether a meeting's place says it was held online ("Virtual", "Virtual Meeting"). */
export const isVirtualPlace = (place: string | null): boolean => /\bvirtual\b/i.test(place ?? "");

// The calendar day of an instant in the meeting's zone (Central), so a range reads as the organizers typed it.
const DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: MEETING_ZONE,
  year: "numeric",
  month: "long",
  day: "numeric",
});
const SHORT = new Intl.DateTimeFormat("en-US", { timeZone: MEETING_ZONE, month: "short" });

function dayOf(date: Date, long: boolean) {
  const parts = Object.fromEntries(DAY.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    month: long ? parts.month! : SHORT.format(date),
    day: Number(parts.day),
    year: Number(parts.year),
  };
}

/** "March 26–28, 2026", "March 31 – April 2, 2026", "March 26, 2026", or "" with no start. In Central time. */
export function dateRange(start: Date | null, end: Date | null, long = true): string {
  if (!start) return "";
  const s = dayOf(start, long);
  const e = end ? dayOf(end, long) : s;
  if (e.day === s.day && e.month === s.month && e.year === s.year) {
    return `${s.month} ${s.day}, ${s.year}`;
  }
  if (e.year !== s.year) return `${s.month} ${s.day}, ${s.year} – ${e.month} ${e.day}, ${e.year}`;
  if (e.month === s.month) return `${s.month} ${s.day}–${e.day}, ${s.year}`;
  return `${s.month} ${s.day} – ${e.month} ${e.day}, ${s.year}`;
}

/** A meeting's name in the Meetings list, which already says "meetings": "2026 Fall". */
export const listMeetingName = (year: number, season: Season): string =>
  `${year} ${SEASON_LABELS[season]}`;

/** The abstracts link in the Meetings list: "161 Abstracts", capitalized like its neighbors Program and Abstract Book. */
export const listAbstractsLink = (count: number): string =>
  `${count} ${count === 1 ? "Abstract" : "Abstracts"}`;

/** A meeting's abstract count as its link says it: "1 abstract", "161 abstracts". */
export const abstractsLabel = (count: number): string => plural(count, "abstract");

/** A link to one of a meeting's documents. */
export type ProgramLink = { href: string; label: string };

/** What a meeting has to read beside its abstracts: its program and its abstract book, each when there is one. */
export type MeetingDocs = { program?: ProgramLink; book?: ProgramLink };

/** A meeting a program or an abstract book can belong to: one on file, or one known only from its documents. */
export type MeetingRef = { slug: string; year: number; season: Season };

/** A published program or abstract book, with the slug of its meeting; null when no meeting on file is its own. */
export type MeetingDocument = {
  slug: string;
  category: string;
  editionSlug: string | null;
  year: number | null;
  season: Season | null;
};

/**
 * Whether a program or abstract book is this meeting's: its meeting on file (documents.listMeetingDocuments), else, for
 * an archive file with none, the meeting of its season and year. Never the file's own slug: an admin may name
 * a file anything.
 */
export function belongsTo(doc: MeetingDocument, meeting: MeetingRef): boolean {
  return doc.editionSlug !== null
    ? doc.editionSlug === meeting.slug
    : doc.year === meeting.year && doc.season === meeting.season;
}

/**
 * The meetings known only from a printed program or abstract book: an archive file whose season and year have no meeting
 * on file, at any stage. Each once, named as a meeting of that season and year is.
 */
export function documentOnlyMeetings(docs: readonly MeetingDocument[]): MeetingRef[] {
  const found = new Map<string, MeetingRef>();
  for (const d of docs) {
    if (d.editionSlug !== null || d.year === null || d.season === null) continue;
    const slug = meetingSlug(d.season, d.year);
    if (!found.has(slug)) found.set(slug, { slug, year: d.year, season: d.season });
  }
  return [...found.values()];
}

/**
 * Each meeting's program (the built one, else the printed PDF from the archive) and abstract book, by meeting slug.
 * withProgram holds the slugs of the meetings with a built program.
 */
export function meetingDocs(
  meetings: readonly MeetingRef[],
  withProgram: ReadonlySet<string>,
  docs: readonly MeetingDocument[],
): Record<string, MeetingDocs> {
  // No inherited keys: a meeting slug is looked up in this by name, and "constructor" is no meeting.
  const found: Record<string, MeetingDocs> = Object.create(null);
  for (const m of meetings) {
    const entry: MeetingDocs = {};
    for (const d of docs) {
      if (!belongsTo(d, m)) continue;
      if (d.category === "abstract_book" && !entry.book) {
        entry.book = { href: `/archive/abstract-books/${d.slug}`, label: "Abstract Book" };
      }
      if (d.category === "program" && !entry.program) {
        entry.program = { href: `/archive/programs/${d.slug}`, label: "Program" };
      }
    }
    if (withProgram.has(m.slug)) {
      entry.program = { href: `/meetings/${m.slug}/program`, label: "Program" };
    }
    if (entry.book || entry.program) found[m.slug] = entry;
  }
  return found;
}

export const NO_TOPIC = "none";

export type TopicGroup<T extends { topic: string | null }> = {
  topic: string | null;
  abstracts: T[];
};

/** Group abstracts by topic in order of first appearance: how the abstracts page lists them. */
export function groupByTopic<T extends { topic: string | null }>(abstracts: T[]): TopicGroup<T>[] {
  const groups: TopicGroup<T>[] = [];
  const index = new Map<string, TopicGroup<T>>();
  for (const a of abstracts) {
    const key = a.topic ?? NO_TOPIC;
    let group = index.get(key);
    if (!group) {
      group = { topic: a.topic, abstracts: [] };
      index.set(key, group);
      groups.push(group);
    }
    group.abstracts.push(a);
  }
  return groups;
}

/** One line of a meeting's abstracts contents: a topic or an oral session, its count, and its heading's id. */
export type ContentsEntry = { label: string; count: number; anchor: string };

/**
 * A meeting's abstracts as a table of contents, in the order the abstracts page lists them: the oral sessions (groups
 * whose every abstract is oral) apart from the topics. Anchors are the abstracts page's group headings, `topic-<n>`.
 */
export function abstractContents<T extends { topic: string | null; format: string | null }>(
  groups: TopicGroup<T>[],
  untopicedLabel: string,
): { sessions: ContentsEntry[]; topics: ContentsEntry[] } {
  const sessions: ContentsEntry[] = [];
  const topics: ContentsEntry[] = [];
  groups.forEach((group, i) => {
    const entry = {
      label: group.topic ?? untopicedLabel,
      count: group.abstracts.length,
      anchor: `topic-${i}`,
    };
    (group.abstracts.every((a) => a.format === "oral") ? sessions : topics).push(entry);
  });
  return { sessions, topics };
}

/** The heading for abstracts with no topic: the oral presentations when every one is oral, else a neutral name. */
export function untopicedLabelOf(
  abstracts: ReadonlyArray<{ topic: string | null; format: string | null }>,
) {
  const untopiced = abstracts.filter((a) => a.topic === null);
  return untopiced.length > 0 && untopiced.every((a) => a.format === "oral")
    ? "Oral Presentations"
    : "Other Presentations";
}

/** The part of a program slot a page shows; the data layer's AbstractSlot carries it. */
export type SlotTimes = {
  /** A calendar day, yyyy-mm-dd (never an instant: it is the same day in every zone). */
  day: string | null;
  startsAt: Date | string | null;
  endsAt: Date | string | null;
  ownTime: boolean;
};

// A calendar day is formatted as the day it is: in UTC, from that day's UTC midnight.
const WEEKDAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "long",
  month: "long",
  day: "numeric",
});
const CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: MEETING_ZONE,
  hour: "numeric",
  minute: "2-digit",
});
const CLOCK_ZONE = new Intl.DateTimeFormat("en-US", {
  timeZone: MEETING_ZONE,
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

/**
 * When a slot is, in Central: "Friday, October 16, 2:00–3:30 PM CDT" for a session, "Friday, October 16, 2:15 PM CDT"
 * for a talk with its own time (its end is not on the program), the day alone when no time is set, or "".
 */
export function slotWhen(slot: SlotTimes): string {
  const at = (value: Date | string | null) => (value === null ? null : new Date(value));
  const day = slot.day === null ? null : new Date(`${slot.day}T00:00:00Z`);
  const start = at(slot.startsAt);
  const end = slot.ownTime ? null : at(slot.endsAt);
  const time = start
    ? end && end > start
      ? `${CLOCK.format(start)}–${CLOCK_ZONE.format(end)}`
      : CLOCK_ZONE.format(start)
    : "";
  return [day ? WEEKDAY.format(day) : "", time].filter((p) => p.length > 0).join(", ");
}
