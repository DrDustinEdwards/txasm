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

/** A link to one of a meeting's documents. */
export type ProgramLink = { href: string; label: string };

/** What a meeting has to read beside its abstracts: its program and its abstract book, each when there is one. */
export type MeetingDocs = { program?: ProgramLink; book?: ProgramLink };

type DocRef = ReadonlyArray<{ slug: string }>;

/**
 * Each meeting's program (the built one, else the printed PDF from the archive) and abstract book. programs and books
 * are archive documents named "<season>-<year>-program" and "<season>-<year>-abstract-book"; a meeting known only
 * from its documents has an entry too.
 */
export function meetingDocs(
  slugs: readonly string[],
  withProgram: ReadonlySet<string>,
  programs: DocRef,
  books: DocRef,
): Record<string, MeetingDocs> {
  // No inherited keys: a meeting slug is looked up in this by name, and "constructor" is no meeting.
  const docs: Record<string, MeetingDocs> = Object.create(null);
  const entry = (slug: string) => (docs[slug] ??= {});
  for (const d of books) {
    entry(d.slug.replace(/-abstract-book$/, "")).book = {
      href: `/archive/abstract-books/${d.slug}`,
      label: "Abstract Book",
    };
  }
  for (const d of programs) {
    entry(d.slug.replace(/-program$/, "")).program = {
      href: `/archive/programs/${d.slug}`,
      label: "Program",
    };
  }
  for (const slug of slugs) {
    if (withProgram.has(slug))
      entry(slug).program = { href: `/meetings/${slug}/program`, label: "Program" };
  }
  return docs;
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
