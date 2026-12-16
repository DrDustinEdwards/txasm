import type { getDataAccess } from "./data-access";
import {
  dateRange,
  documentOnlyMeetings,
  meetingDocs,
  venueLine,
  type ProgramLink,
} from "./meeting-display";
import { meetingName, newestMeetingFirst, type Season } from "./vocab";

/** One past meeting as the archive lists it: on the Meetings page, and filtered on Abstract Books and Programs. */
export interface PastMeeting {
  slug: string;
  /** "2026 Fall Meeting". */
  label: string;
  year: number;
  season: Season;
  when: string;
  where: string;
  /** The host city alone, for the list: "Austin, TX". Empty when none is on record. */
  city: string;
  abstracts: number;
  program: ProgramLink | null;
  book: ProgramLink | null;
}

/**
 * Every meeting the branch has a record of, newest first (in one year the fall meeting came after the spring one):
 * those on file with their dates, place and abstracts, then the ones known only from a printed program or an abstract
 * book. Each carries its program and abstract book when there is one. With `slug`, only that meeting is read (a list of
 * none when there is no such meeting): one meeting's page reads one meeting's counts.
 */
export async function pastMeetings(
  da: ReturnType<typeof getDataAccess>,
  only?: { slug: string },
): Promise<PastMeeting[]> {
  const [all, withProgram, docs] = await Promise.all([
    da.editions.listPublic(only),
    da.programSessions.listSlugsWithProgram(only),
    da.documents.listMeetingDocuments(),
  ]);
  // A scheduled meeting has its program out but has not met yet: it is the next meeting, not a past one.
  const meetings = all.filter((m) => m.status !== "scheduled");
  // Known only from its documents: a file linked to no meeting, of a season and year with no meeting on file at all.
  const fromDocs = documentOnlyMeetings(all, docs).filter((m) => !only || m.slug === only.slug);
  const found = meetingDocs([...meetings, ...fromDocs], new Set(withProgram), docs);
  const row = (slug: string, year: number, season: Season) => ({
    slug,
    label: meetingName(season, year),
    year,
    season,
    program: found[slug]?.program ?? null,
    book: found[slug]?.book ?? null,
  });
  return [
    ...meetings.map((m) => ({
      ...row(m.slug, m.year, m.season),
      when: dateRange(m.meetingStartsAt, m.meetingEndsAt),
      where: venueLine(m.venueName, m.city),
      city: m.city?.trim() ?? "",
      abstracts: m.abstractCount,
    })),
    ...fromDocs.map((m) => ({
      ...row(m.slug, m.year, m.season),
      when: "",
      where: "",
      city: "",
      abstracts: 0,
    })),
  ].sort(newestMeetingFirst);
}
