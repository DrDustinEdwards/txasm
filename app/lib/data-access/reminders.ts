import { and, asc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { withNames } from "./people-find";
import * as schema from "../../db/schema";
import { isBlankDraft, submissionWindow } from "./abstract-rules";
import { type Actor, type DB, ForbiddenError, isChair } from "./core";
import { loadEntries, loadSheetTotals } from "./judging-facts";
import { abstractsTiedTo, ownAbstractIds } from "./own-abstract";

export type ReminderRole = "reviewer" | "judge";

export interface OpenWork {
  userId: string;
  name: string | null;
  email: string;
  /** The abstracts this person has still to review, score, or submit. */
  open: { assignmentId?: string; abstractId: string; title: string }[];
}

// Who has not finished: each reviewer's reviews that are not sent, each judge's score sheets still to score, and each
// author's drafts that are not submitted, so the chair can email them what is left. A chair's own abstracts are left out
// of the reviewers' and judges' lists, as everywhere the chair reads who judges or reviews them.
export function createReminders(db: DB) {
  // A judge's sheet is due until it is scored under the rubric of the presentation's format, the test the judge's own
  // list uses. A presentation not yet set as oral or poster, or no longer in the competition, has no sheet to fill in.
  async function stillDue<T extends { assignmentId: string; abstractId: string }>(
    editionId: string,
    query: PromiseLike<T[]>,
  ): Promise<T[]> {
    const [rows, entries, sheets] = await Promise.all([
      query,
      loadEntries(db, editionId),
      loadSheetTotals(db, editionId),
    ]);
    const formats = new Map(entries.map((e) => [e.id, e.format]));
    return rows.filter((r) => {
      const format = formats.get(r.abstractId);
      return !!format && sheets.total(r.assignmentId, format) === null;
    });
  }

  return {
    // Only while submission is open, and only a draft its author can finish: one an organizer started is the
    // organizers' to finish (abstracts-entered.ts), and a blank one holds nothing to come back to.
    async openDrafts(actor: Actor, editionId: string): Promise<OpenWork[]> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const edition = await db.query.edition.findFirst({
        where: eq(schema.edition.id, editionId),
      });
      if (!edition || submissionWindow(edition) !== "open") return [];
      const rows = await db
        .select({
          abstractId: schema.abstract.id,
          title: schema.abstract.title,
          bodyText: schema.abstract.bodyText,
          categoryId: schema.abstract.categoryId,
          level: schema.abstract.level,
          userId: schema.user.id,
          name: schema.user.name,
          email: schema.user.email,
        })
        .from(schema.abstract)
        .innerJoin(schema.user, eq(schema.user.id, schema.abstract.submitterId))
        .where(
          and(
            eq(schema.abstract.editionId, editionId),
            eq(schema.abstract.status, "draft"),
            isNull(schema.abstract.enteredById),
          ),
        )
        .orderBy(asc(schema.user.email), asc(schema.abstract.title));
      return group(
        rows.filter((row) => !isBlankDraft(row)),
        new Set(),
      );
    },

    async openWork(actor: Actor, editionId: string, role: ReminderRole): Promise<OpenWork[]> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const rows =
        role === "reviewer"
          ? await db
              .select({
                assignmentId: schema.reviewAssignment.id,
                abstractId: schema.abstract.id,
                title: schema.abstract.title,
                userId: schema.user.id,
                name: schema.user.name,
                email: schema.user.email,
              })
              .from(schema.reviewAssignment)
              .innerJoin(
                schema.abstract,
                eq(schema.abstract.id, schema.reviewAssignment.abstractId),
              )
              .innerJoin(schema.user, eq(schema.user.id, schema.reviewAssignment.reviewerId))
              // The reviewer still holds the role: an assignment outlives a revoked grant.
              .innerJoin(
                schema.roleGrant,
                and(
                  eq(schema.roleGrant.userId, schema.reviewAssignment.reviewerId),
                  eq(schema.roleGrant.editionId, schema.reviewAssignment.editionId),
                  eq(schema.roleGrant.role, "reviewer"),
                  eq(schema.roleGrant.status, "active"),
                ),
              )
              .leftJoin(schema.review, eq(schema.review.assignmentId, schema.reviewAssignment.id))
              .where(
                and(
                  eq(schema.reviewAssignment.editionId, editionId),
                  // Only an abstract still in review: a decided, withdrawn or draft one has nothing left to review.
                  inArray(schema.abstract.status, ["submitted", "under_review"]),
                  // Not yet sent: no review row, or one still a draft.
                  or(isNull(schema.review.status), ne(schema.review.status, "submitted")),
                ),
              )
              .orderBy(asc(schema.user.email), asc(schema.abstract.title))
          : await stillDue(
              editionId,
              db
                .select({
                  assignmentId: schema.judgeAssignment.id,
                  abstractId: schema.abstract.id,
                  title: schema.abstract.title,
                  userId: schema.user.id,
                  name: schema.user.name,
                  email: schema.user.email,
                })
                .from(schema.judgeAssignment)
                .innerJoin(
                  schema.abstract,
                  eq(schema.abstract.id, schema.judgeAssignment.abstractId),
                )
                .innerJoin(schema.user, eq(schema.user.id, schema.judgeAssignment.judgeId))
                .innerJoin(
                  schema.roleGrant,
                  and(
                    eq(schema.roleGrant.userId, schema.judgeAssignment.judgeId),
                    eq(schema.roleGrant.editionId, schema.judgeAssignment.editionId),
                    eq(schema.roleGrant.role, "judge"),
                    eq(schema.roleGrant.status, "active"),
                  ),
                )
                .where(eq(schema.judgeAssignment.editionId, editionId))
                .orderBy(asc(schema.user.email), asc(schema.abstract.title)),
            );
      const work = group(
        await withNames(db, rows),
        await ownAbstractIds(db, actor, [...new Set(rows.map((r) => r.abstractId))]),
      );
      // Nobody is chased for an abstract they have since turned out to have written or mentored: they cannot send it.
      const left = await Promise.all(
        work.map(async (person) => {
          const tied = await abstractsTiedTo(
            db,
            person.userId,
            person.open.map((o) => o.abstractId),
          );
          return { ...person, open: person.open.filter((o) => !tied.has(o.abstractId)) };
        }),
      );
      return left.filter((person) => person.open.length > 0);
    },
  };
}

function group(
  rows: {
    assignmentId?: string;
    abstractId: string;
    title: string;
    userId: string;
    name: string | null;
    email: string;
  }[],
  own: Set<string>,
): OpenWork[] {
  const byUser = new Map<string, OpenWork>();
  for (const row of rows) {
    if (own.has(row.abstractId)) continue;
    const entry = byUser.get(row.userId) ?? {
      userId: row.userId,
      name: row.name,
      email: row.email,
      open: [],
    };
    entry.open.push({
      assignmentId: row.assignmentId,
      abstractId: row.abstractId,
      title: row.title,
    });
    byUser.set(row.userId, entry);
  }
  return [...byUser.values()];
}
