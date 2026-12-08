// Display helpers for the meetings list and its abstract pages. Dates are Central, the zone of every meeting.
import { MEETING_ZONE } from "./format";

export function venueLine(venueName: string | null, city: string | null): string {
  return [venueName, city]
    .map((p) => (p ? p.trim() : ""))
    .filter((p) => p.length > 0)
    .join(", ");
}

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

/** Group newest-first meetings by decade, keeping order. */
export function groupByDecade<T extends { year: number }>(
  meetings: T[],
): Array<{ decade: number; meetings: T[] }> {
  const groups: Array<{ decade: number; meetings: T[] }> = [];
  for (const m of meetings) {
    const decade = Math.floor(m.year / 10) * 10;
    let g = groups[groups.length - 1];
    if (!g || g.decade !== decade) {
      g = { decade, meetings: [] };
      groups.push(g);
    }
    g.meetings.push(m);
  }
  return groups;
}

/** A meeting's one best "where to read the program" link, or null when none leads anywhere. */
export type ProgramLink = { href: string; label: string };

type DocRef = ReadonlyArray<{ slug: string }>;

/**
 * Program (built), else Program (PDF) from the archive, else Abstract book (PDF), else null: the same order as the
 * Trail (app/lib/trail.ts). programs and books are archive documents named "<season>-<year>-program" and
 * "<season>-<year>-abstract-book".
 */
export function programLinks(
  slugs: readonly string[],
  withProgram: ReadonlySet<string>,
  programs: DocRef,
  books: DocRef,
): Record<string, ProgramLink> {
  // No inherited keys: a meeting slug is looked up in this by name, and "constructor" is no link.
  const links: Record<string, ProgramLink> = Object.create(null);
  for (const d of books) {
    links[d.slug.replace(/-abstract-book$/, "")] = {
      href: `/archive/abstract-books/${d.slug}`,
      label: "Abstract book (PDF)",
    };
  }
  for (const d of programs) {
    links[d.slug.replace(/-program$/, "")] = {
      href: `/archive/programs/${d.slug}`,
      label: "Program (PDF)",
    };
  }
  for (const slug of slugs) {
    if (withProgram.has(slug))
      links[slug] = { href: `/meetings/${slug}/program`, label: "Program" };
  }
  return links;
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
