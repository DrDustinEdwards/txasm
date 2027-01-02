import { and, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import { isoDay } from "@drdustinedwards/site-helpers/xml";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { groupByDay, type ScheduleDay } from "capsomer/behavior/schedule";
import { formatDeadline, MEETING_ZONE } from "../format";
import {
  EDITION_STATUS_LABELS,
  type EditionStatus,
  type Invitation,
  PROGRAM_ITEM_KINDS,
  type ProgramItemKind,
} from "../vocab";
import { inBookOrder, presentingAuthorNames } from "./book-model";
import { type DB, ValidationError } from "./core";
import type { Officer } from "./officers";
import type { SpeakerPublic, SponsorPublic } from "./speakers-sponsors";

// Program (schedule) types. Sessions hold items; an item is either an accepted
// abstract or a custom entry. Resolved shapes carry what both the admin builder
// and the public view need; titles are stored sanitized HTML, plain text fields
// are escaped at render time.

export interface ProgramSessionInput {
  editionId: string;
  title: string;
  sessionDate?: Date | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  location?: string | null;
  moderator?: string | null;
  moderatorInvitation?: Invitation | null;
  /** Links the moderator to the person on file with this address; the address is not kept. */
  moderatorEmail?: string | null;
}

export interface ProgramSessionPatch {
  title?: string;
  sessionDate?: Date | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  location?: string | null;
  moderator?: string | null;
  moderatorInvitation?: Invitation | null;
  moderatorEmail?: string | null;
}

export function assertKind(kind: string): ProgramItemKind {
  if (!PROGRAM_ITEM_KINDS.includes(kind as ProgramItemKind)) {
    throw new ValidationError("Choose a valid item kind.");
  }
  return kind as ProgramItemKind;
}

export interface ProgramItemPatch {
  kind?: ProgramItemKind;
  customTitle?: string;
  note?: string | null;
  /** A time on its session's day ("09:15", Central), or null for none. */
  time?: string | null;
}

interface ProgramItemResolved {
  id: string;
  kind: ProgramItemKind;
  sortOrder: number;
  startsAt: Date | null;
  note: string | null;
  abstractId: string | null;
  abstractCode: string | null; // book_entry.code from the published book; null until publish
  abstractTitle: string | null; // sanitized HTML
  /** Its abstract was withdrawn or is not accepted any more, so the public program leaves it out. */
  hidden: boolean;
  presentingAuthorName: string | null;
  speakerId: string | null;
  speakerName: string | null; // plain text
  speakerTalkTitle: string | null; // plain text
  customTitle: string | null; // plain text
}

/** A session as the public and the printed program show it. */
export interface PublicProgramSession {
  id: string;
  title: string;
  sessionDate: Date | null;
  startsAt: Date | null;
  endsAt: Date | null;
  location: string | null;
  moderator: string | null; // plain text, escaped at render time
  sortOrder: number;
  items: ProgramItemResolved[];
}

export interface ProgramSessionResolved extends PublicProgramSession {
  moderatorInvitation: Invitation | null;
}

export interface ProgramAbstractOption {
  abstractId: string;
  code: string | null; // book_entry.code from the published book, null until publish
  title: string; // sanitized HTML
  presentingAuthorName: string | null;
  /** The decided format (the decision's, else the abstract's own), null when it was never set. */
  format: "oral" | "poster" | null;
}

// One day of the program: its key (yyyy-mm-dd, or capsomer's NO_DATE for
// sessions with no date) and its time slots, each one session or several that
// overlap in time as parallel tracks (Capsomer's Schedule).
export type ProgramDay<S = PublicProgramSession> = ScheduleDay<S>;

export interface PublicProgram {
  days: ProgramDay[];
  sponsors: SponsorPublic[];
  speakers: SpeakerPublic[];
}

export interface ProgramSchedule {
  days: ProgramDay<ProgramSessionResolved>[];
  meetingStartsAt: Date | null;
  meetingEndsAt: Date | null;
}

// title and bio fields hold stored sanitized HTML rendered verbatim, plain text
// (rooms, moderators, names) is escaped by the renderer.
export interface ProgramBookData {
  meeting: {
    name: string;
    meetingStartsAt: Date | null;
    meetingEndsAt: Date | null;
    venueName: string | null;
    city: string | null;
    orgName: string;
    orgFullName: string;
    shortName: string;
  };
  /** The current officers, with only what the public Branch Officers page shows of them. */
  officers: Pick<Officer, "role" | "name" | "affiliation" | "email">[];
  days: ProgramDay[];
  speakers: SpeakerPublic[];
  sponsors: SponsorPublic[];
}

// Group resolved sessions by day (the session date, else its start's day in Central time),
// then within a day into slots: overlapping [startsAt, endsAt) run in parallel,
// ordered by location; sessions with no time each stand alone. The no-date
// bucket is last.
export function programDays<S extends PublicProgramSession>(sessions: S[]): ProgramDay<S>[] {
  return groupByDay(
    sessions,
    (s) => ({
      start: s.startsAt,
      end: s.endsAt,
      day: isoDay(s.sessionDate),
      track: s.location,
      order: s.sortOrder,
    }),
    MEETING_ZONE,
  );
}

/**
 * Where and when an abstract is presented, from its meeting's public program: the session's day, the item's own start
 * (else the session's), the session's end and its room. `ownTime` says the start is the item's own, so the end is the
 * session's, not the talk's.
 */
export interface AbstractSlot {
  editionSlug: string;
  sessionTitle: string;
  kind: ProgramItemKind;
  /** A calendar day (yyyy-mm-dd), not an instant: the day typed on the session, else its start's day in Central. */
  day: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  ownTime: boolean;
  location: string | null;
  meeting: { name: string; venueName: string | null; city: string | null };
}

// The stages with a public program; archived meetings keep theirs.
export const PROGRAM_PUBLIC_STATUSES: readonly EditionStatus[] = [
  "scheduled",
  "complete",
  "archived",
];

// A meeting that has happened shows its abstracts. A scheduled one shows them from its own date, which can come after
// the program (txasm.org posted the Spring 2026 program on March 6 and the abstracts on March 31).
const HELD_STATUSES: readonly EditionStatus[] = ["complete", "archived"];

export function abstractsArePublic(
  ed: { status: EditionStatus; abstractsPublicAt: Date | null },
  now: Date = new Date(),
): boolean {
  if (HELD_STATUSES.includes(ed.status)) return true;
  return (
    ed.status === "scheduled" &&
    ed.abstractsPublicAt !== null &&
    ed.abstractsPublicAt.getTime() <= now.getTime()
  );
}

/**
 * What is still hidden from the public about a meeting, and what would show it, in words for whoever reads it: the
 * stage and the Abstracts Public date are changed by whoever sets the meeting up. Null once both are public.
 */
export function publicWaits(
  ed: { status: EditionStatus; abstractsPublicAt: Date | null },
  now: Date = new Date(),
): string | null {
  if (abstractsArePublic(ed, now)) return null;
  const from = ed.abstractsPublicAt ? formatDeadline(ed.abstractsPublicAt) : null;
  if (!PROGRAM_PUBLIC_STATUSES.includes(ed.status)) {
    return `The program and abstracts are not public yet. The program shows once the stage moves from ${EDITION_STATUS_LABELS[ed.status]} to ${EDITION_STATUS_LABELS.scheduled}${
      from
        ? `; abstracts then show from ${from}.`
        : ", and the abstracts once the Abstracts Public date is set in the meeting's settings."
    }`;
  }
  return from
    ? `The program is public. The abstracts become public on ${from}.`
    : "The program is public. The abstracts are not until the Abstracts Public date is set in the meeting's settings.";
}

// The same rule for a raw query that names the edition table "e".
export function abstractsPublicSql(now: Date = new Date()): SQL {
  return sql`(e.status IN ('complete', 'archived') OR (e.status = 'scheduled' AND e.abstracts_public_at <= ${now.getTime()}))`;
}

// Presentation codes from the edition's published abstract book, keyed by
// abstract id. Empty until the book is published: the program never computes
// its own numbering, it only mirrors book_entry.code (the board number for a
// poster, the speaking order for an oral). Draft books stay invisible here, so
// rearranging before publish never shows a code that could still change.
export async function publishedBookCodes(db: DB, editionId: string): Promise<Map<string, string>> {
  const codes = new Map<string, string>();
  const book = (
    await db
      .select({
        id: schema.abstractBook.id,
        status: schema.abstractBook.status,
      })
      .from(schema.abstractBook)
      .where(eq(schema.abstractBook.editionId, editionId))
      .limit(1)
  )[0];
  if (!book || book.status !== "published") return codes;
  const entries = await db
    .select({
      abstractId: schema.bookEntry.abstractId,
      code: schema.bookEntry.code,
      included: schema.bookEntry.included,
    })
    .from(schema.bookEntry)
    .where(eq(schema.bookEntry.bookId, book.id));
  for (const e of entries) {
    if (e.included && e.code) codes.set(e.abstractId, e.code);
  }
  return codes;
}

// Accepted abstracts for an edition in the book's default order (category
// sortOrder then name, uncategorized last, title-sorted within a group). Used
// to order the add-to-session picker; it carries no number of its own, the
// displayed code always comes from publishedBookCodes.
export async function acceptedAbstractsInBookOrder(
  db: DB,
  editionId: string,
): Promise<
  Array<{
    abstractId: string;
    title: string;
    presentingAuthorName: string | null;
    format: "oral" | "poster" | null;
  }>
> {
  const absRows = await db
    .select({
      id: schema.abstract.id,
      title: schema.abstract.title,
      categoryId: schema.abstract.categoryId,
      format: schema.abstract.format,
      decided: schema.decision.presentationType,
    })
    .from(schema.abstract)
    .leftJoin(schema.decision, eq(schema.decision.abstractId, schema.abstract.id))
    .where(and(eq(schema.abstract.editionId, editionId), eq(schema.abstract.status, "accepted")));
  if (absRows.length === 0) return [];

  const categoryRows = await db
    .select()
    .from(schema.abstractCategory)
    .where(eq(schema.abstractCategory.editionId, editionId))
    .orderBy(schema.abstractCategory.sortOrder, schema.abstractCategory.name);
  const presenting = await presentingAuthorNames(
    db,
    absRows.map((a) => a.id),
  );
  const ordered = inBookOrder(absRows, categoryRows);

  return ordered.map((row) => ({
    abstractId: row.id,
    title: row.title,
    presentingAuthorName: presenting.get(row.id) ?? null,
    format: (row.decided ?? row.format) as "oral" | "poster" | null,
  }));
}

// A person is named on the public and the printed program once confirmed, or when no invitation was tracked: never while
// only invited, or after declining. The slot keeps its kind label ("Invited speaker") until then.
const isAnnounced = (invitation: Invitation | null) =>
  invitation === null || invitation === "confirmed";
export const announced = (
  column:
    | typeof schema.invitedSpeaker.invitation
    | typeof schema.programSession.moderatorInvitation,
) => or(isNull(column), eq(column, "confirmed"));

type Invited = { name: string | null; invitation: Invitation | null };
/** The status to save with a speaker's or a moderator's name. It belongs to the person: under a new name a status sent
 * back unchanged starts again at invited, one the chair changed in the same save is kept, and no name has none. */
export function invitationAfter(was: Invited, now: Invited): Invitation | null {
  if (!now.name) return null;
  const carried = now.name !== was.name && now.invitation === was.invitation;
  return carried && now.invitation ? "invited" : now.invitation;
}

// Turn raw session and item rows into the resolved shape the builder and the
// public view render. Abstract items get their presentation code from the
// published book's book_entry.code (absent until the book is published) and
// their title and presenting author from a direct fetch, so the builder still
// shows an item whose abstract is no longer accepted (with a null code). The
// public program (publicOnly) leaves such an item out.
async function resolveProgram(
  db: DB,
  editionId: string,
  sessions: Array<typeof schema.programSession.$inferSelect>,
  allItems: Array<typeof schema.programItem.$inferSelect>,
  publicOnly: boolean,
): Promise<ProgramSessionResolved[]> {
  const refIds = [
    ...new Set(allItems.map((i) => i.abstractId).filter((x): x is string => x !== null)),
  ];
  // Invited-speaker items: resolve name and talk title from a direct fetch, so an item whose speaker was later removed
  // (speaker_id set null) still renders by its kind label.
  const speakerRefIds = [
    ...new Set(allItems.map((i) => i.speakerId).filter((x): x is string => x !== null)),
  ];
  // The four reads need only the items, so they run side by side rather than one trip after another.
  const [codeById, absRows, speakerRows, presentingById] = await Promise.all([
    publishedBookCodes(db, editionId),
    db
      .select({
        id: schema.abstract.id,
        title: schema.abstract.title,
        status: schema.abstract.status,
      })
      .from(schema.abstract)
      .where(inList(schema.abstract.id, refIds)),
    speakerRefIds.length > 0
      ? db
          .select({
            id: schema.invitedSpeaker.id,
            name: schema.invitedSpeaker.name,
            talkTitle: schema.invitedSpeaker.talkTitle,
          })
          .from(schema.invitedSpeaker)
          .where(
            and(
              inList(schema.invitedSpeaker.id, speakerRefIds),
              publicOnly ? announced(schema.invitedSpeaker.invitation) : undefined,
            ),
          )
      : Promise.resolve([]),
    presentingAuthorNames(db, refIds),
  ]);
  const notAccepted = new Set(absRows.filter((a) => a.status !== "accepted").map((a) => a.id));
  const items = publicOnly
    ? allItems.filter((i) => !i.abstractId || !notAccepted.has(i.abstractId))
    : allItems;
  const speakerNameById = new Map(speakerRows.map((sp) => [sp.id, sp.name]));
  const speakerTalkById = new Map(speakerRows.map((sp) => [sp.id, sp.talkTitle]));
  const titleById = new Map(absRows.map((a) => [a.id, a.title]));

  const itemsBySession = new Map<string, typeof items>();
  for (const item of items) {
    const list = itemsBySession.get(item.sessionId) ?? [];
    list.push(item);
    itemsBySession.set(item.sessionId, list);
  }

  return [...sessions]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((s) => ({
      id: s.id,
      title: s.title,
      sessionDate: s.sessionDate,
      startsAt: s.startsAt,
      endsAt: s.endsAt,
      location: s.location,
      moderator: s.moderator,
      moderatorInvitation: s.moderatorInvitation,
      sortOrder: s.sortOrder,
      items: (itemsBySession.get(s.id) ?? [])
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((item) => ({
          id: item.id,
          kind: item.kind,
          sortOrder: item.sortOrder,
          startsAt: item.startsAt,
          note: item.note,
          abstractId: item.abstractId,
          abstractCode: item.abstractId ? (codeById.get(item.abstractId) ?? null) : null,
          hidden: !!item.abstractId && notAccepted.has(item.abstractId),
          abstractTitle: item.abstractId ? (titleById.get(item.abstractId) ?? null) : null,
          presentingAuthorName: item.abstractId
            ? (presentingById.get(item.abstractId) ?? null)
            : null,
          speakerId: item.speakerId,
          speakerName: item.speakerId ? (speakerNameById.get(item.speakerId) ?? null) : null,
          speakerTalkTitle: item.speakerId ? (speakerTalkById.get(item.speakerId) ?? null) : null,
          customTitle: item.customTitle,
        })),
    }));
}

export async function loadResolvedProgram(
  db: DB,
  editionId: string,
  publicOnly = false,
): Promise<ProgramSessionResolved[]> {
  // The sessions and their items together: the items by their sessions' meeting, so neither waits on the other.
  const [sessions, joined] = await Promise.all([
    db
      .select()
      .from(schema.programSession)
      .where(eq(schema.programSession.editionId, editionId))
      .orderBy(schema.programSession.sortOrder),
    db
      .select({ item: schema.programItem })
      .from(schema.programItem)
      .innerJoin(schema.programSession, eq(schema.programItem.sessionId, schema.programSession.id))
      .where(eq(schema.programSession.editionId, editionId))
      .orderBy(schema.programItem.sortOrder),
  ]);
  if (sessions.length === 0) return [];
  const items = joined.map((r) => r.item);
  return resolveProgram(db, editionId, sessions, items, publicOnly);
}

/** The program as the public and the printed one show it: no moderator who is not confirmed, and no one's status. */
export async function loadPublicProgram(
  db: DB,
  editionId: string,
): Promise<PublicProgramSession[]> {
  const sessions = await loadResolvedProgram(db, editionId, true);
  return sessions.map(({ moderatorInvitation, ...session }) => ({
    ...session,
    moderator: isAnnounced(moderatorInvitation) ? session.moderator : null,
  }));
}

/** The speakers a public or printed program names. */
export function listEditionSpeakers(db: DB, editionId: string) {
  return db
    .select({
      id: schema.invitedSpeaker.id,
      name: schema.invitedSpeaker.name,
      affiliation: schema.invitedSpeaker.affiliation,
      role: schema.invitedSpeaker.role,
      talkTitle: schema.invitedSpeaker.talkTitle,
      bio: schema.invitedSpeaker.bio,
    })
    .from(schema.invitedSpeaker)
    .where(
      and(
        eq(schema.invitedSpeaker.editionId, editionId),
        announced(schema.invitedSpeaker.invitation),
      ),
    )
    .orderBy(schema.invitedSpeaker.sortOrder, schema.invitedSpeaker.name);
}

export function listEditionSponsors(db: DB, editionId: string) {
  return db
    .select({
      id: schema.sponsor.id,
      name: schema.sponsor.name,
      tier: schema.sponsor.tier,
      url: schema.sponsor.url,
    })
    .from(schema.sponsor)
    .where(eq(schema.sponsor.editionId, editionId))
    .orderBy(schema.sponsor.sortOrder, schema.sponsor.name);
}
