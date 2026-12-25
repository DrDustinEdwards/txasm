// Student award judging, the judge's side (their own entries and score sheets) and the chair's results.
import { and, asc, eq, sql } from "drizzle-orm";
import { chunked, rowsPerInsert } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { awardCompetition } from "../award-competition";
import { RUBRICS, scoresOf } from "../rubrics";
import {
  type Actor,
  ConflictOfInterestError,
  type DB,
  ForbiddenError,
  isChair,
  isJudge,
  NotFoundError,
  FieldErrors,
  ValidationError,
} from "./core";
import {
  assertJudgingOpen,
  closedAt,
  listItems,
  loadEntries,
  loadJudges,
  loadJudgesAndFormer,
  loadSheetTotals,
} from "./judging-facts";
import { resultGroups } from "./judging-groups";
import { conflictLabel, conflictOf, JUDGE_CONFLICT_WORDS, MIN_JUDGES } from "./judging-model";
import { ownAbstractIds } from "./own-abstract";

export interface ScoreInput {
  assignmentId: string;
  scores: Record<string, number>;
  comment?: string;
}

export function createJudgeScores(db: DB) {
  // The assignment, only for the judge it belongs to while they still hold the meeting's judge grant.
  async function ownAssignment(actor: Actor, assignmentId: string) {
    const row = await db.query.judgeAssignment.findFirst({
      where: eq(schema.judgeAssignment.id, assignmentId),
    });
    if (!row) throw new NotFoundError();
    if (row.judgeId !== actor.userId || !isJudge(actor, row.editionId)) throw new ForbiddenError();
    return row;
  }

  function myAssignments(actor: Actor, editionId?: string) {
    return db
      .select()
      .from(schema.judgeAssignment)
      .where(
        and(
          eq(schema.judgeAssignment.judgeId, actor.userId),
          editionId ? eq(schema.judgeAssignment.editionId, editionId) : undefined,
        ),
      )
      .orderBy(asc(schema.judgeAssignment.createdAt), asc(schema.judgeAssignment.id));
  }

  /** A judge's assignments in the order of the day: by when each entry's session starts, then as they were assigned. */
  function inDayOrder<A extends { abstractId: string }>(
    assignments: A[],
    entries: { id: string; session: { startsAt: Date | null } | null }[],
  ): A[] {
    const starts = new Map(entries.map((e) => [e.id, e.session?.startsAt?.getTime() ?? Infinity]));
    const at = (a: A) => starts.get(a.abstractId) ?? Infinity;
    return [...assignments].sort((a, b) => (at(a) === at(b) ? 0 : at(a) < at(b) ? -1 : 1));
  }

  return {
    /** The judge's own entries in every meeting they still judge, in the order of the day. */
    async listMine(actor: Actor) {
      const mine = (await myAssignments(actor)).filter((a) => isJudge(actor, a.editionId));
      const editionIds = [...new Set(mine.map((a) => a.editionId))];
      const meetings = await Promise.all(
        editionIds.map(async (editionId) => {
          const [edition] = await db
            .select({ name: schema.edition.name })
            .from(schema.edition)
            .where(eq(schema.edition.id, editionId));
          const [entries, sheets] = await Promise.all([
            loadEntries(db, editionId),
            loadSheetTotals(db, editionId),
          ]);
          return {
            editionId,
            name: edition?.name ?? "",
            closed: !!(await closedAt(db, editionId)),
            entries: inDayOrder(
              mine.filter((a) => a.editionId === editionId),
              entries,
            ).flatMap((a) => {
              const entry = entries.find((e) => e.id === a.abstractId);
              // An entry that left the competition is no longer the judge's to score.
              if (!entry) return [];
              return {
                assignmentId: a.id,
                code: entry.code,
                title: entry.title,
                presenter: entry.presenter,
                level: entry.level,
                format: entry.format,
                session: entry.session,
                scored: sheets.total(a.id, entry.format) !== null,
              };
            }),
          };
        }),
      );
      return meetings;
    },

    /** One entry's score sheet for its judge: the entry, its rubric, what they saved, and where to go next. */
    async scoreSheet(actor: Actor, assignmentId: string) {
      const assignment = await ownAssignment(actor, assignmentId);
      const [entries, sheets, mine] = await Promise.all([
        loadEntries(db, assignment.editionId),
        loadSheetTotals(db, assignment.editionId),
        myAssignments(actor, assignment.editionId),
      ]);
      const entry = entries.find((e) => e.id === assignment.abstractId);
      if (!entry) throw new NotFoundError();
      // An entry that left the competition is no longer the judge's to score, so it is not in the count.
      const formats = new Map(entries.map((e) => [e.id, e.format]));
      const all = inDayOrder(
        mine.filter((a) => formats.has(a.abstractId)),
        entries,
      );
      // In the order the sheet prints them: an item added later still stands with its section.
      const sections = entry.format ? RUBRICS[entry.format].sections : [];
      const criteria = (
        entry.format ? await listItems(db, assignment.editionId, entry.format) : []
      ).sort((a, b) => sections.indexOf(a.section) - sections.indexOf(b.section));
      const items = new Set(criteria.map((c) => c.id));
      const scores = (
        await db
          .select({ itemId: schema.judgingScore.itemId, score: schema.judgingScore.score })
          .from(schema.judgingScore)
          .where(eq(schema.judgingScore.assignmentId, assignmentId))
      ).filter((s) => items.has(s.itemId));
      const at = all.findIndex((a) => a.id === assignmentId);
      // The next sheet still to score, looking forward from this one and then around to the start.
      // An entry with no format has no sheet yet.
      const next = [...all.slice(at + 1), ...all.slice(0, at)].find((a) => {
        const format = formats.get(a.abstractId);
        return !!format && sheets.total(a.id, format) === null;
      });
      return {
        assignmentId,
        editionId: assignment.editionId,
        position: at + 1,
        total: all.length,
        nextAssignmentId: next?.id ?? null,
        closed: !!(await closedAt(db, assignment.editionId)),
        entry: {
          code: entry.code,
          title: entry.title,
          presenter: entry.presenter,
          level: entry.level,
          format: entry.format,
          session: entry.session,
        },
        criteria,
        scores: Object.fromEntries(scores.map((s) => [s.itemId, s.score])),
        comment: assignment.comment ?? "",
        scored: sheets.total(assignmentId, entry.format) !== null,
      };
    },

    /** Save a full sheet: every item of the entry's rubric scored on its scale. Refused once judging is closed, and across any conflict. */
    async save(actor: Actor, input: ScoreInput) {
      const assignment = await ownAssignment(actor, input.assignmentId);
      await assertJudgingOpen(db, assignment.editionId);
      const [entry] = await loadEntries(db, assignment.editionId, assignment.abstractId);
      if (!entry) throw new NotFoundError();
      // Checked again at scoring: a mentor or an institution may have been typed after the assignment was made.
      const judge = (await loadJudges(db, assignment.editionId)).find(
        (j) => j.userId === actor.userId,
      );
      const reason = judge ? conflictOf(judge, entry) : null;
      if (!judge || reason) {
        throw new ConflictOfInterestError(
          reason
            ? `You cannot score this: a judge who ${JUDGE_CONFLICT_WORDS[reason]}.`
            : undefined,
        );
      }
      if (!entry.format) {
        throw new ValidationError(
          "This presentation is not yet set as oral or poster, so it has no rubric. Tell a chair.",
        );
      }
      const criteria = await listItems(db, assignment.editionId, entry.format);
      if (criteria.length === 0) throw new ValidationError("This meeting has no rubric yet.");
      const allowed = scoresOf(entry.format);
      const { min, max } = RUBRICS[entry.format];
      const rows = criteria.map((criterion) => ({
        assignmentId: assignment.id,
        itemId: criterion.id,
        score: input.scores[criterion.id],
      }));
      // Every item without a score at once, each by its place on the sheet.
      const unscored = criteria.filter(
        (criterion) => !allowed.includes(input.scores[criterion.id]),
      );
      if (unscored.length > 0) {
        throw new FieldErrors(
          unscored.map((criterion) => ({
            id: `score-${criterion.id}`,
            text: `Choose a score from ${min} to ${max} for "${criterion.label}".`,
          })),
        );
      }
      // Judging closed since the check above stops the sheet in its own statements: the first one finds no row and
      // sets a value the column refuses, so D1 rolls the batch back and a result the chair has read does not move.
      const closed = sql`EXISTS (SELECT 1 FROM judging_round WHERE edition_id = ${assignment.editionId} AND closed_at IS NOT NULL)`;
      try {
        await db.batch([
          db
            .update(schema.judgeAssignment)
            .set({ judgeId: sql`NULL` })
            .where(and(eq(schema.judgeAssignment.id, assignment.id), closed)),
          db.delete(schema.judgingScore).where(eq(schema.judgingScore.assignmentId, assignment.id)),
          // A score row binds 3 columns: a long rubric is more than one insert (D1 binds 100 values a statement).
          ...chunked(rows, rowsPerInsert(3)).map((part) =>
            db.insert(schema.judgingScore).values(part),
          ),
          db
            .update(schema.judgeAssignment)
            .set({ comment: input.comment?.trim() || null, submittedAt: new Date() })
            .where(eq(schema.judgeAssignment.id, assignment.id)),
        ]);
      } catch (error) {
        await assertJudgingOpen(db, assignment.editionId);
        throw error;
      }
    },

    /** A judge steps away from an entry: the conflict is recorded and the assignment, with any scores, removed. */
    async declareConflict(actor: Actor, input: { assignmentId: string; note?: string }) {
      const assignment = await ownAssignment(actor, input.assignmentId);
      await assertJudgingOpen(db, assignment.editionId);
      const [entry] = await loadEntries(db, assignment.editionId, assignment.abstractId);
      if (!entry) throw new NotFoundError();
      // A conflict removes the assignment and with it every score: a judge whose scores count cannot step away. Scores
      // under the other rubric, from before the entry changed between oral and poster, no longer count.
      const sheets = await loadSheetTotals(db, assignment.editionId);
      if (sheets.total(assignment.id, entry.format) !== null) {
        throw new ValidationError(
          "You have already scored this presentation, so a conflict can no longer be declared.",
        );
      }
      await db.batch([
        db
          .insert(schema.judgeConflict)
          .values({
            editionId: assignment.editionId,
            abstractId: assignment.abstractId,
            judgeId: actor.userId,
            note: input.note?.trim() || null,
          })
          .onConflictDoNothing(),
        db.delete(schema.judgeAssignment).where(eq(schema.judgeAssignment.id, assignment.id)),
      ]);
    },

    /**
     * The chair's results: each group ranked by the mean of its judges' totals, with every judge's total and
     * comment. Chairs and admins only; no judge or author reaches this. A chair's own entries are ranked with the rest,
     * so the others keep their true places, and then left out: `hiddenOwn` counts them.
     */
    async results(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const entries = await loadEntries(db, editionId);
      const [own, judges, sheets, totals, items, awards] = await Promise.all([
        ownAbstractIds(
          db,
          actor,
          entries.map((e) => e.id),
        ),
        loadJudgesAndFormer(db, editionId),
        db
          .select({
            id: schema.judgeAssignment.id,
            abstractId: schema.judgeAssignment.abstractId,
            comment: schema.judgeAssignment.comment,
            judgeId: schema.judgeAssignment.judgeId,
            judgeName: schema.user.name,
            judgeEmail: schema.user.email,
          })
          .from(schema.judgeAssignment)
          .innerJoin(schema.user, eq(schema.judgeAssignment.judgeId, schema.user.id))
          .where(eq(schema.judgeAssignment.editionId, editionId))
          .orderBy(asc(schema.user.email)),
        loadSheetTotals(db, editionId),
        listItems(db, editionId),
        db
          .select()
          .from(schema.award)
          .where(eq(schema.award.forStudents, true))
          .orderBy(asc(schema.award.sortOrder), asc(schema.award.name)),
      ]);
      const rows = entries.map((entry) => {
        const mine = sheets.filter((s) => s.abstractId === entry.id);
        const scored = mine.flatMap((s) => {
          const total = totals.total(s.id, entry.format);
          if (total === null) return [];
          const judge = judges.find((j) => j.userId === s.judgeId);
          return [
            {
              name: s.judgeName || s.judgeEmail,
              total,
              comment: s.comment ?? "",
              conflict: conflictLabel(judge, entry),
            },
          ];
        });
        return {
          id: entry.id,
          code: entry.code,
          title: entry.title,
          presenter: entry.presenter,
          level: entry.level,
          format: entry.format,
          category: entry.category,
          assigned: mine.length,
          judges: scored,
          totals: scored.map((j) => j.total),
          short: scored.length < MIN_JUDGES,
        };
      });
      /** The most a sheet can total under a rubric. */
      const maxOf = (format: "oral" | "poster" | null) =>
        format ? items.filter((i) => i.rubric === format).length * RUBRICS[format].max : 0;
      return {
        closedAt: await closedAt(db, editionId),
        hiddenOwn: own.size,
        groups: resultGroups(
          rows,
          awards.map((award) => ({ id: award.id, ...awardCompetition(award) })),
        )
          .map((group) => ({
            ...group,
            entries: group.entries.filter((e) => !own.has(e.id)),
            maxTotal: maxOf(group.format),
          }))
          // Every oral and poster group is listed, but not a topic or an undecided group left with nothing to show.
          .filter((group) => group.entries.length > 0 || (group.format && !group.topic)),
      };
    },
  };
}
