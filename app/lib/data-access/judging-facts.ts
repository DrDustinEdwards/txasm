// What judging reads about a meeting's competition entries and its judges. Nothing here checks who is asking; the
// callers in judging.ts and judging-scores.ts do.
import { and, asc, eq, inArray, isNotNull, or, sql, sum } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import { identitiesOf } from "./own-abstract";
import type { Identity } from "./people-names";
import * as schema from "../../db/schema";
import { STUDENT_LEVELS, type AbstractFormat, type StudentLevel } from "../vocab";
import { type DB, DeadlinePassedError } from "./core";
import { type EntryFacts, type JudgeFacts, pairKey } from "./judging-model";
import { withNames } from "./people-find";

export interface CompetitionEntry extends EntryFacts {
  code: string | null;
  title: string;
  level: StudentLevel;
  format: AbstractFormat | null;
  /** The topic the abstract was entered under. */
  category: string | null;
  presenter: string;
  session: { title: string; startsAt: Date | null; location: string | null } | null;
}

/** Who is on each abstract and where its presenter is, in the order given: what a conflict of interest is read from. */
export async function entryFacts(
  db: DB,
  rows: { id: string; submitterId: string; mentorEmail: string | null }[],
): Promise<(EntryFacts & { presenter: string })[]> {
  const ids = rows.map((r) => r.id);
  const authors = await db
    .select()
    .from(schema.author)
    .where(inList(schema.author.abstractId, ids))
    .orderBy(asc(schema.author.ordinal));
  const places = await db
    .select({
      abstractId: schema.affiliation.abstractId,
      institution: schema.affiliation.institution,
      authorId: schema.authorAffiliation.authorId,
    })
    .from(schema.affiliation)
    .leftJoin(
      schema.authorAffiliation,
      eq(schema.authorAffiliation.affiliationId, schema.affiliation.id),
    )
    .where(inList(schema.affiliation.abstractId, ids));

  return rows.map((row): EntryFacts & { presenter: string } => {
    const mine = authors.filter((a) => a.abstractId === row.id);
    const presenting = mine.filter((a) => a.isPresenting);
    const presenters = presenting.length > 0 ? presenting : mine.slice(0, 1);
    const printed = places.filter((p) => p.abstractId === row.id);
    // A presenter with no affiliation ticked is taken to be at every institution on the abstract.
    const institutions = presenters.flatMap((presenter) => {
      const linked = printed.filter((p) => p.authorId === presenter.id);
      return (linked.length > 0 ? linked : printed).map((p) => p.institution);
    });
    return {
      id: row.id,
      submitterId: row.submitterId,
      mentorEmail: row.mentorEmail,
      authors: mine,
      presenter: presenters.map((a) => `${a.firstName} ${a.lastName}`.trim()).join(", "),
      presenterInstitutions: [...new Set(institutions)],
    };
  });
}

/** The competition entries of a meeting: accepted student abstracts entered for the award. One id narrows to it. */
export async function loadEntries(
  db: DB,
  editionId: string,
  abstractId?: string,
): Promise<CompetitionEntry[]> {
  const rows = await db
    .select({
      id: schema.abstract.id,
      title: schema.abstract.title,
      level: schema.abstract.level,
      format: schema.abstract.format,
      submitterId: schema.abstract.submitterId,
      mentorEmail: schema.abstract.mentorEmail,
      // A draft book's codes can still change, so judges see only a published book's code (or the abstract's own).
      code: sql<
        string | null
      >`coalesce(case when exists (select 1 from abstract_book where abstract_book.id = ${schema.bookEntry.bookId} and abstract_book.status = 'published') then ${schema.bookEntry.code} end, ${schema.abstract.code})`,
      sessionTitle: schema.programSession.title,
      sessionStartsAt: sql<
        number | null
      >`coalesce(${schema.programItem.startsAt}, ${schema.programSession.startsAt})`,
      sessionLocation: schema.programSession.location,
      category: schema.abstractCategory.name,
    })
    .from(schema.abstract)
    .leftJoin(schema.abstractCategory, eq(schema.abstractCategory.id, schema.abstract.categoryId))
    .leftJoin(schema.bookEntry, eq(schema.bookEntry.abstractId, schema.abstract.id))
    .leftJoin(schema.programItem, eq(schema.programItem.abstractId, schema.abstract.id))
    .leftJoin(schema.programSession, eq(schema.programSession.id, schema.programItem.sessionId))
    .where(
      and(
        eq(schema.abstract.editionId, editionId),
        eq(schema.abstract.status, "accepted"),
        eq(schema.abstract.inCompetition, true),
        inList(schema.abstract.level, STUDENT_LEVELS),
        abstractId ? eq(schema.abstract.id, abstractId) : undefined,
      ),
    )
    .orderBy(asc(schema.abstract.title));
  const facts = await entryFacts(db, rows);
  return rows.map((row, i) => ({
    ...facts[i],
    title: row.title,
    code: row.code,
    level: row.level as StudentLevel,
    format: row.format,
    category: row.category,
    session: row.sessionTitle
      ? {
          title: row.sessionTitle,
          startsAt: row.sessionStartsAt === null ? null : new Date(row.sessionStartsAt),
          location: row.sessionLocation,
        }
      : null,
  }));
}

export interface JudgeRow extends JudgeFacts {
  name: string | null;
  email: string;
  /** Whether they still hold the meeting's judge grant. */
  active: boolean;
  /** The institution the chair typed for this judge, if any. */
  institution: string;
}

/** The schools on the person record of each of these people, and on every record merged with it: each keeps its own. */
export async function recordedInstitutions(db: DB, identities: Map<string, Identity>) {
  const records = await db
    .select({ id: schema.person.id, institution: schema.person.institution })
    .from(schema.person)
    .where(
      inList(
        schema.person.id,
        [...identities.values()].flatMap((who) => [...who.personIds]),
      ),
    );
  return (who: Identity) =>
    records.flatMap((r) => (r.institution && who.personIds.has(r.id) ? [r.institution] : []));
}

/**
 * The meeting's judges, and the former ones still on an entry, whose scores count. A judge's institutions are the one the chair typed, the
 * one on the registration they made for this meeting, and those on their person record and every record merged with it,
 * each matched by their sign-in address.
 */
export async function loadJudgesAndFormer(db: DB, editionId: string): Promise<JudgeRow[]> {
  const onEntries = db
    .select({ id: schema.judgeAssignment.judgeId })
    .from(schema.judgeAssignment)
    .where(eq(schema.judgeAssignment.editionId, editionId));
  const found = await db
    .select({
      userId: schema.user.id,
      grantId: schema.roleGrant.id,
      name: schema.user.name,
      email: schema.user.email,
      typed: schema.judgeProfile.institution,
      registered: schema.registration.institution,
    })
    .from(schema.user)
    .leftJoin(
      schema.roleGrant,
      and(
        eq(schema.roleGrant.userId, schema.user.id),
        eq(schema.roleGrant.editionId, editionId),
        eq(schema.roleGrant.role, "judge"),
        eq(schema.roleGrant.status, "active"),
      ),
    )
    .leftJoin(
      schema.judgeProfile,
      and(
        eq(schema.judgeProfile.userId, schema.user.id),
        eq(schema.judgeProfile.editionId, editionId),
      ),
    )
    .leftJoin(
      schema.registration,
      and(
        eq(schema.registration.editionId, editionId),
        eq(schema.registration.email, sql`lower(${schema.user.email})`),
        // Only the judge's own registration: an institution someone else typed beside the judge's address is not theirs.
        eq(schema.registration.registeredById, schema.user.id),
      ),
    )
    .where(or(isNotNull(schema.roleGrant.id), inArray(schema.user.id, onEntries)))
    .orderBy(asc(schema.user.email));
  const rows = await withNames(db, found);
  const identities = await identitiesOf(
    db,
    rows.map((row) => row.email),
  );
  const recorded = await recordedInstitutions(db, identities);
  return rows.map((row) => {
    const identity = identities.get(row.email.trim().toLowerCase())!;
    return {
      userId: row.userId,
      active: row.grantId !== null,
      identity,
      name: row.name,
      email: row.email,
      institution: row.typed ?? "",
      institutions: [row.typed, row.registered, ...recorded(identity)].filter(
        (v): v is string => !!v,
      ),
    };
  });
}

/** The people holding an active judge grant for the meeting. */
export const loadJudges = async (db: DB, editionId: string) =>
  (await loadJudgesAndFormer(db, editionId)).filter((judge) => judge.active);

/** The conflicts judges declared themselves, and the same as a set of pairKey strings. */
export async function loadDeclared(db: DB, editionId: string) {
  const rows = await db
    .select({
      abstractId: schema.judgeConflict.abstractId,
      judgeId: schema.judgeConflict.judgeId,
      note: schema.judgeConflict.note,
    })
    .from(schema.judgeConflict)
    .where(eq(schema.judgeConflict.editionId, editionId));
  return { rows, pairs: new Set(rows.map((r) => pairKey(r.abstractId, r.judgeId))) };
}

export async function closedAt(db: DB, editionId: string): Promise<Date | null> {
  const round = await db.query.judgingRound.findFirst({
    where: eq(schema.judgingRound.editionId, editionId),
  });
  return round?.closedAt ?? null;
}

/** A condition for a write that must not land once judging has closed: the check before it can be a moment old. */
export function judgingStillOpen(editionId: string) {
  return sql`not exists (select 1 from judging_round where edition_id = ${editionId} and closed_at is not null)`;
}

export async function assertJudgingOpen(db: DB, editionId: string) {
  if (await closedAt(db, editionId)) {
    throw new DeadlinePassedError("Judging is closed for this meeting.");
  }
}

/** A meeting's rubric items, each rubric's in the order it prints them. */
export function listItems(db: DB, editionId: string, rubric?: AbstractFormat) {
  return db
    .select()
    .from(schema.judgingItem)
    .where(
      and(
        eq(schema.judgingItem.editionId, editionId),
        rubric ? eq(schema.judgingItem.rubric, rubric) : undefined,
      ),
    )
    .orderBy(asc(schema.judgingItem.sortOrder), asc(schema.judgingItem.createdAt));
}

/**
 * The total of each submitted score sheet of a meeting, under the rubric its scores belong to. A sheet scored under the
 * other rubric (the entry changed between oral and poster) has no total for the new one, so it counts as not scored.
 */
export async function loadSheetTotals(db: DB, editionId: string) {
  const rows = await db
    .select({
      assignmentId: schema.judgingScore.assignmentId,
      rubric: schema.judgingItem.rubric,
      total: sum(schema.judgingScore.score),
    })
    .from(schema.judgingScore)
    .innerJoin(schema.judgingItem, eq(schema.judgingItem.id, schema.judgingScore.itemId))
    .innerJoin(
      schema.judgeAssignment,
      eq(schema.judgeAssignment.id, schema.judgingScore.assignmentId),
    )
    .where(
      and(
        eq(schema.judgeAssignment.editionId, editionId),
        isNotNull(schema.judgeAssignment.submittedAt),
      ),
    )
    .groupBy(schema.judgingScore.assignmentId, schema.judgingItem.rubric);
  const totals = new Map(rows.map((r) => [`${r.assignmentId} ${r.rubric}`, Number(r.total)]));
  return {
    total: (assignmentId: string, rubric: AbstractFormat | null): number | null =>
      totals.get(`${assignmentId} ${rubric}`) ?? null,
  };
}
