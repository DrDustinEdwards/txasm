import type { getDataAccess } from "./data-access";
import { dateRange, meetingDocs, venueLine, type ProgramLink } from "./meeting-display";
import { meetingName, type Season } from "./vocab";

/** One past meeting as the archive lists it: on the Meetings page, and filtered on Abstract Books and Programs. */
export interface PastMeeting {
  slug: string;
  /** "2026 Fall Meeting". */
  label: string;
  year: number;
  season: Season;
  when: string;
  where: string;
  abstracts: number;
  program: ProgramLink | null;
  book: ProgramLink | null;
}

const byNewest = (a: PastMeeting, b: PastMeeting) =>
  b.year - a.year || (a.season === b.season ? 0 : a.season === "fall" ? -1 : 1);

/**
 * Every meeting the branch has a record of, newest first (in one year the fall meeting came after the spring one):
 * those on file with their dates, place and abstracts, then the ones known only from a printed program or an abstract
 * book. Each carries its program and abstract book when there is one.
 */
export async function pastMeetings(da: ReturnType<typeof getDataAccess>): Promise<PastMeeting[]> {
  const [all, withProgram, programs, books] = await Promise.all([
    da.editions.listPublic(),
    da.programSessions.listSlugsWithProgram(),
    da.documents.listByCategory("program"),
    da.documents.listByCategory("abstract_book"),
  ]);
  // A scheduled meeting has its program out but has not met yet: it is the next meeting, not a past one.
  const meetings = all.filter((m) => m.status !== "scheduled");
  const docs = meetingDocs(
    meetings.map((m) => m.slug),
    new Set(withProgram),
    programs,
    books,
  );
  const row = (slug: string, year: number, season: Season) => ({
    slug,
    label: meetingName(season, year),
    year,
    season,
    program: docs[slug]?.program ?? null,
    book: docs[slug]?.book ?? null,
  });
  const onFile = new Set(all.map((m) => m.slug));
  const fromDocs = new Map<string, PastMeeting>();
  for (const d of [...programs, ...books]) {
    if (d.year === null || d.season === null) continue;
    const slug = d.slug.replace(/-(program|abstract-book)$/, "");
    if (onFile.has(slug) || fromDocs.has(slug)) continue;
    fromDocs.set(slug, { ...row(slug, d.year, d.season), when: "", where: "", abstracts: 0 });
  }
  return [
    ...meetings.map((m) => ({
      ...row(m.slug, m.year, m.season),
      when: dateRange(m.meetingStartsAt, m.meetingEndsAt),
      where: venueLine(m.venueName, m.city),
      abstracts: m.abstractCount,
    })),
    ...fromDocs.values(),
  ].sort(byNewest);
}
