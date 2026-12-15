// Student award judging, the chair's side: the rubric, opening and closing, the judges and who judges what.
import { and, count, eq } from "drizzle-orm";
import { chunked, rowsPerInsert } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { DEFAULT_JUDGES_PER_ENTRY, JUDGING_SECTIONS, type JudgingSection } from "../vocab";
import {
  type Actor,
  ConflictOfInterestError,
  type DB,
  ForbiddenError,
  isChair,
  isJudge,
  NotFoundError,
  runBatch,
  ValidationError,
} from "./core";
import {
  assertJudgingOpen,
  closedAt,
  listCriteria,
  loadDeclared,
  loadEntries,
  loadJudges,
} from "./judging-facts";
import { conflictOf, JUDGE_CONFLICT_WORDS, pairKey, planAssignments } from "./judging-model";
import { ownAbstractIds, refuseOwnAbstract } from "./own-abstract";

export interface CriterionInput {
  section: string;
  label: string;
  description?: string;
}

const DEFAULT_RUBRIC: Array<[JudgingSection, string, string]> = [
  [
    "content",
    "Scientific question and background",
    "The question is clear, and the background shows why it matters.",
  ],
  ["content", "Methods", "The approach fits the question and is explained well enough to follow."],
  [
    "content",
    "Results and interpretation",
    "The data support the conclusions, and limits are acknowledged.",
  ],
  [
    "presentation",
    "Clarity of the slides or poster",
    "Well organized, readable, with figures that are easy to understand.",
  ],
  [
    "presentation",
    "Delivery and handling of questions",
    "Speaks clearly, keeps to time, and answers questions with understanding.",
  ],
];

function cleanCriterion(input: CriterionInput) {
  if (!(JUDGING_SECTIONS as readonly string[]).includes(input.section)) {
    throw new ValidationError("Choose content or presentation.");
  }
  const label = input.label.trim();
  if (!label) throw new ValidationError("Give the item a name.");
  return {
    section: input.section as JudgingSection,
    label,
    description: input.description?.trim() || null,
  };
}

function requireChair(actor: Actor, editionId: string) {
  if (!isChair(actor, editionId)) throw new ForbiddenError();
}

export function createJudging(db: DB) {
  // Adding or removing an item after scoring starts would leave score sheets that no longer add up alike.
  async function assertNoScores(editionId: string) {
    const [{ n }] = await db
      .select({ n: count() })
      .from(schema.judgeScore)
      .innerJoin(
        schema.judgeAssignment,
        eq(schema.judgeScore.assignmentId, schema.judgeAssignment.id),
      )
      .where(eq(schema.judgeAssignment.editionId, editionId));
    if (n > 0) {
      throw new ValidationError(
        "Judges have started scoring, so items can no longer be added or removed.",
      );
    }
  }

  async function criterionFor(actor: Actor, criterionId: string) {
    const row = await db.query.judgingCriterion.findFirst({
      where: eq(schema.judgingCriterion.id, criterionId),
    });
    if (!row) throw new NotFoundError();
    requireChair(actor, row.editionId);
    return row;
  }

  return {
    /** The rubric, for the chair who edits it and the judges who score with it. */
    async criteria(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId) && !isJudge(actor, editionId)) throw new ForbiddenError();
      return listCriteria(db, editionId);
    },

    /** The rubric as submitters read it before they enter: the headings and what each looks for, no scores. */
    async publicRubric(editionId: string) {
      const rows = await listCriteria(db, editionId);
      return rows.map((c) => ({
        id: c.id,
        section: c.section,
        label: c.label,
        description: c.description ?? "",
      }));
    },

    async addCriterion(actor: Actor, editionId: string, input: CriterionInput) {
      requireChair(actor, editionId);
      const values = cleanCriterion(input);
      await assertNoScores(editionId);
      const existing = await listCriteria(db, editionId);
      await db
        .insert(schema.judgingCriterion)
        // After the last one, not the count: a criterion removed earlier leaves a gap the count would reuse.
        .values({
          editionId,
          ...values,
          sortOrder: existing.reduce((top, c) => Math.max(top, c.sortOrder + 1), 0),
        });
    },

    async updateCriterion(actor: Actor, criterionId: string, input: CriterionInput) {
      const row = await criterionFor(actor, criterionId);
      const values = cleanCriterion(input);
      if (values.section !== row.section) await assertNoScores(row.editionId);
      await db
        .update(schema.judgingCriterion)
        .set(values)
        .where(eq(schema.judgingCriterion.id, criterionId));
    },

    async removeCriterion(actor: Actor, criterionId: string) {
      const row = await criterionFor(actor, criterionId);
      await assertNoScores(row.editionId);
      await db.delete(schema.judgingCriterion).where(eq(schema.judgingCriterion.id, criterionId));
    },

    /** The standard five items, for a meeting whose rubric is still empty. */
    async loadDefaultRubric(actor: Actor, editionId: string) {
      requireChair(actor, editionId);
      if ((await listCriteria(db, editionId)).length > 0) {
        throw new ValidationError("This meeting already has a rubric.");
      }
      await db.insert(schema.judgingCriterion).values(
        DEFAULT_RUBRIC.map(([section, label, description], sortOrder) => ({
          editionId,
          section,
          label,
          description,
          sortOrder,
        })),
      );
    },

    /** Close judging (no score can change after) or open it again. */
    async setClosed(actor: Actor, editionId: string, closed: boolean) {
      requireChair(actor, editionId);
      const at = closed ? new Date() : null;
      await db
        .insert(schema.judgingRound)
        .values({ editionId, closedAt: at })
        .onConflictDoUpdate({ target: schema.judgingRound.editionId, set: { closedAt: at } });
    },

    /** Everything the chair's page shows: the judges with their load, and each entry with its judges. */
    async board(actor: Actor, editionId: string) {
      requireChair(actor, editionId);
      const [entries, judges, declared, assignments, closed] = await Promise.all([
        loadEntries(db, editionId),
        loadJudges(db, editionId),
        loadDeclared(db, editionId),
        db
          .select()
          .from(schema.judgeAssignment)
          .where(eq(schema.judgeAssignment.editionId, editionId)),
        closedAt(db, editionId),
      ]);
      const nameOf = new Map(judges.map((j) => [j.userId, j.name || j.email]));
      // A chair's own entry shows no judges: another chair or an admin seats them.
      const own = await ownAbstractIds(
        db,
        actor,
        entries.map((e) => e.id),
      );
      return {
        closedAt: closed,
        judges: judges.map((judge) => {
          const mine = assignments.filter((a) => a.judgeId === judge.userId);
          return {
            userId: judge.userId,
            name: judge.name,
            email: judge.email,
            institution: judge.institution,
            knownInstitutions: judge.institutions,
            assigned: mine.length,
            scored: mine.filter((a) => a.submittedAt).length,
          };
        }),
        entries: entries.map((entry) => {
          const seated = own.has(entry.id)
            ? []
            : assignments.filter((a) => a.abstractId === entry.id);
          return {
            own: own.has(entry.id),
            id: entry.id,
            code: entry.code,
            title: entry.title,
            level: entry.level,
            format: entry.format,
            presenter: entry.presenter,
            institutions: entry.presenterInstitutions,
            judges: seated.map((a) => ({
              assignmentId: a.id,
              judgeId: a.judgeId,
              // A judge whose grant was removed keeps the seat until the chair removes it.
              name: nameOf.get(a.judgeId) ?? "Former judge",
              scored: !!a.submittedAt,
            })),
            // Judges who stepped aside from this entry, with the reason they gave.
            steppedAside: declared.rows
              .filter((c) => c.abstractId === entry.id && !own.has(entry.id))
              .map((c) => ({ name: nameOf.get(c.judgeId) ?? "Former judge", note: c.note })),
            // The judges who could still be given this entry.
            free: judges
              .filter(
                (judge) =>
                  !own.has(entry.id) &&
                  !seated.some((a) => a.judgeId === judge.userId) &&
                  !declared.pairs.has(pairKey(entry.id, judge.userId)) &&
                  conflictOf(judge, entry) === null,
              )
              .map((judge) => ({ userId: judge.userId, name: judge.name || judge.email })),
          };
        }),
      };
    },

    /** Where a judge works, so they are kept off presenters from the same place. Blank clears it. */
    async setJudgeInstitution(
      actor: Actor,
      input: { editionId: string; userId: string; institution: string },
    ) {
      requireChair(actor, input.editionId);
      const judges = await loadJudges(db, input.editionId);
      if (!judges.some((j) => j.userId === input.userId)) throw new NotFoundError();
      const institution = input.institution.trim();
      const key = and(
        eq(schema.judgeProfile.editionId, input.editionId),
        eq(schema.judgeProfile.userId, input.userId),
      );
      if (!institution) {
        await db.delete(schema.judgeProfile).where(key);
        return;
      }
      await db
        .insert(schema.judgeProfile)
        .values({ editionId: input.editionId, userId: input.userId, institution })
        .onConflictDoUpdate({
          target: [schema.judgeProfile.editionId, schema.judgeProfile.userId],
          set: { institution },
        });
    },

    /** Give one judge one entry. Refused when the judge has any conflict with it. */
    async assign(actor: Actor, input: { editionId: string; abstractId: string; judgeId: string }) {
      requireChair(actor, input.editionId);
      await refuseOwnAbstract(db, actor, input.abstractId, "give judges to");
      await assertJudgingOpen(db, input.editionId);
      const [entry] = await loadEntries(db, input.editionId, input.abstractId);
      if (!entry) throw new NotFoundError("That presentation is not in the competition.");
      const judge = (await loadJudges(db, input.editionId)).find((j) => j.userId === input.judgeId);
      if (!judge) throw new ValidationError("That person is not a judge for this meeting.");
      const declared = await loadDeclared(db, input.editionId);
      const reason = declared.pairs.has(pairKey(entry.id, judge.userId))
        ? "declared"
        : conflictOf(judge, entry);
      if (reason) {
        throw new ConflictOfInterestError(`This judge ${JUDGE_CONFLICT_WORDS[reason]}.`);
      }
      await db
        .insert(schema.judgeAssignment)
        .values({
          editionId: input.editionId,
          abstractId: entry.id,
          judgeId: judge.userId,
          assignedById: actor.userId,
        })
        .onConflictDoNothing();
    },

    /** Take a judge off an entry; any scores they saved for it go with the assignment. */
    async unassign(actor: Actor, assignmentId: string) {
      const row = await db.query.judgeAssignment.findFirst({
        where: eq(schema.judgeAssignment.id, assignmentId),
      });
      if (!row) throw new NotFoundError();
      requireChair(actor, row.editionId);
      await refuseOwnAbstract(db, actor, row.abstractId, "take judges off");
      // Closed judging keeps the scores that were saved: taking a judge off would delete them.
      await assertJudgingOpen(db, row.editionId);
      await db.delete(schema.judgeAssignment).where(eq(schema.judgeAssignment.id, assignmentId));
    },

    /** Bring every entry up to `perEntry` judges, spreading the work evenly and never across a conflict. */
    async autoAssign(actor: Actor, editionId: string, perEntry = DEFAULT_JUDGES_PER_ENTRY) {
      requireChair(actor, editionId);
      if (!Number.isInteger(perEntry) || perEntry < 1 || perEntry > 10) {
        throw new ValidationError("Judges for each presentation must be a number from 1 to 10.");
      }
      await assertJudgingOpen(db, editionId);
      const [entries, judges, declared, existing] = await Promise.all([
        loadEntries(db, editionId),
        loadJudges(db, editionId),
        loadDeclared(db, editionId),
        db
          .select({
            abstractId: schema.judgeAssignment.abstractId,
            judgeId: schema.judgeAssignment.judgeId,
          })
          .from(schema.judgeAssignment)
          .where(eq(schema.judgeAssignment.editionId, editionId)),
      ]);
      const plan = planAssignments({
        entries,
        judges,
        existing,
        declared: declared.pairs,
        perEntry,
      });
      const now = new Date();
      const rows = plan.map((p) => ({
        id: crypto.randomUUID(),
        editionId,
        ...p,
        assignedById: actor.userId,
        createdAt: now,
        updatedAt: now,
      }));
      // An assignment row binds 7 columns.
      await runBatch(
        db,
        chunked(rows, rowsPerInsert(7)).map((part) =>
          db.insert(schema.judgeAssignment).values(part).onConflictDoNothing(),
        ),
      );
      const seats = new Map<string, number>();
      for (const a of [...existing, ...plan]) {
        seats.set(a.abstractId, (seats.get(a.abstractId) ?? 0) + 1);
      }
      return {
        assigned: plan.length,
        short: entries.filter((e) => (seats.get(e.id) ?? 0) < perEntry).length,
      };
    },
  };
}
