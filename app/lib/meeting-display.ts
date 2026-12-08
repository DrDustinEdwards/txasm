// Display helpers for the meetings list and its abstract pages. Dates are UTC so they match what admins entered.

export function venueLine(venueName: string | null, city: string | null): string {
  return [venueName, city]
    .map((p) => (p ? p.trim() : ""))
    .filter((p) => p.length > 0)
    .join(", ");
}

const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const MONTH_LONG = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });

/** "March 26–28, 2026", "March 31 – April 2, 2026", "March 26, 2026", or "" with no start. */
export function dateRange(start: Date | null, end: Date | null, long = true): string {
  if (!start) return "";
  const fmt = long ? MONTH_LONG : MONTH;
  const sm = fmt.format(start);
  const sd = start.getUTCDate();
  const sy = start.getUTCFullYear();
  if (!end || (end.getUTCDate() === sd && end.getUTCMonth() === start.getUTCMonth())) {
    return `${sm} ${sd}, ${sy}`;
  }
  const em = fmt.format(end);
  const ed = end.getUTCDate();
  const ey = end.getUTCFullYear();
  if (ey !== sy) return `${sm} ${sd}, ${sy} – ${em} ${ed}, ${ey}`;
  if (em === sm) return `${sm} ${sd}–${ed}, ${sy}`;
  return `${sm} ${sd} – ${em} ${ed}, ${sy}`;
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
  const links: Record<string, ProgramLink> = {};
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
