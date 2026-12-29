import { and, eq, inArray, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { isEmptyRichText } from "capsomer/behavior/rich-text-field";
import { sanitizeBody } from "../richtext";
import { DECISION_OUTCOMES, type DecisionOutcome, type PresentationType } from "../vocab";
import { submittedAbstracts } from "./abstracts-chair";
import { createDecisionRelease, isReleased } from "./decision-release";
import { assertResultStands } from "./abstract-rules";
import { chairsAbstract, ownAbstractIds, refuseOwnAbstract } from "./own-abstract";
import {
  type Actor,
  type DB,
  ForbiddenError,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";

export interface DecisionInput {
  abstractId: string;
  outcome: DecisionOutcome;
  presentationType?: PresentationType | null;
  decisionMessage?: string;
}

// Decisions: the chair reads the reviews and records accept/reject/revise per
// abstract. One decision per abstract. A recorded decision is staged: its author cannot see it and the
// abstract's status has not moved. releaseDecisions publishes every staged decision of a meeting at once,
// moves the statuses and emails (or marks in-app) each author.
/** The mean of each abstract's review totals. A review with no scores does not count as a zero. */
export function averageTotals(rows: Array<{ abstractId: string; total: number }>) {
  const sums = new Map<string, { sum: number; n: number }>();
  for (const { abstractId, total } of rows) {
    const at = sums.get(abstractId) ?? { sum: 0, n: 0 };
    sums.set(abstractId, { sum: at.sum + total, n: at.n + 1 });
  }
  return new Map([...sums].map(([id, { sum, n }]) => [id, sum / n]));
}

export function createDecisions(db: DB) {
  return {
    ...createDecisionRelease(db),
    // Chair/admin of the meeting stages the decision for one abstract. presentationType is required on
    // accept and dropped otherwise. The message is sanitized with the body allowlist. Nothing else changes
    // until release. A released decision is cleared before it is decided again. A draft or withdrawn
    // abstract has no decision.
    async setDecision(actor: Actor, input: DecisionInput) {
      const abs = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, input.abstractId),
      });
      if (!abs) throw new NotFoundError();
      if (!isChair(actor, abs.editionId)) throw new ForbiddenError();

      if (!DECISION_OUTCOMES.includes(input.outcome)) {
        throw new ValidationError("Choose accept, reject, or revise.");
      }

      let presentationType: PresentationType | null = null;
      if (input.outcome === "accept") {
        if (input.presentationType !== "oral" && input.presentationType !== "poster") {
          throw new ValidationError("Choose oral or poster for an accepted abstract.");
        }
        presentationType = input.presentationType;
      }

      const sanitized = input.decisionMessage ? sanitizeBody(input.decisionMessage) : null;
      const message = sanitized && !isEmptyRichText(sanitized) ? sanitized : null;

      if (abs.status === "draft" || abs.status === "withdrawn") {
        throw new ValidationError("Only a submitted abstract can be decided.");
      }
      await refuseOwnAbstract(db, actor, abs.id, "decide");

      if (await isReleased(db, input.abstractId)) {
        throw new ValidationError("Clear the released decision before deciding again.");
      }

      const fields = {
        outcome: input.outcome,
        presentationType,
        decisionMessage: message,
        decidedById: actor.userId,
        decidedAt: new Date(),
      };
      // Written only while the abstract can still be decided: one withdrawn between the check above and this write gets
      // no decision.
      const notReleased = sql`NOT EXISTS (SELECT 1 FROM decision_release WHERE abstract_id = ${input.abstractId})`;
      const decidable = sql`EXISTS (SELECT 1 FROM abstract WHERE id = ${input.abstractId} AND status NOT IN ('draft', 'withdrawn'))`;
      const [, wrote] = await db.batch([
        db
          .insert(schema.decision)
          .values({ editionId: abs.editionId, abstractId: input.abstractId, ...fields })
          // The update applies only while the decision is not released: a release between the check above and this
          // write leaves the released decision as it was.
          .onConflictDoUpdate({
            target: schema.decision.abstractId,
            set: fields,
            setWhere: notReleased,
          }),
        db
          .delete(schema.decision)
          .where(
            and(
              eq(schema.decision.abstractId, input.abstractId),
              sql`NOT ${decidable}`,
              notReleased,
            ),
          )
          .returning({ id: schema.decision.id }),
      ]);
      if (wrote.length > 0) throw new ValidationError("Only a submitted abstract can be decided.");

      return this.getForAbstract(actor, input.abstractId);
    },

    async listForEdition(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const { rows, ids, namesByAbstract } = await submittedAbstracts(db, editionId);
      if (rows.length === 0) return [];

      const submittedOf = and(
        inList(schema.review.abstractId, ids),
        eq(schema.review.status, "submitted"),
      );
      // Every read below needs only the abstracts, so they run side by side rather than one trip after another.
      const [submittedReviews, scores, decisionRows, own] = await Promise.all([
        db
          .select({
            id: schema.review.id,
            abstractId: schema.review.abstractId,
            recommendation: schema.review.recommendation,
          })
          .from(schema.review)
          .where(submittedOf),
        db
          .select({ reviewId: schema.reviewScore.reviewId, score: schema.reviewScore.score })
          .from(schema.reviewScore)
          .innerJoin(schema.review, eq(schema.review.id, schema.reviewScore.reviewId))
          .where(submittedOf),
        db
          .select({
            decision: schema.decision,
            releasedAt: schema.decisionRelease.releasedAt,
          })
          .from(schema.decision)
          .leftJoin(
            schema.decisionRelease,
            eq(schema.decisionRelease.abstractId, schema.decision.abstractId),
          )
          .where(inList(schema.decision.abstractId, ids)),
        ownAbstractIds(db, actor, ids),
      ]);
      const totalByReview = new Map<string, number>();
      for (const s of scores) {
        totalByReview.set(s.reviewId, (totalByReview.get(s.reviewId) ?? 0) + s.score);
      }
      const averageByAbstract = averageTotals(
        submittedReviews.flatMap((r) =>
          totalByReview.has(r.id)
            ? [{ abstractId: r.abstractId, total: totalByReview.get(r.id)! }]
            : [],
        ),
      );

      const emptySummary = () => ({ accept: 0, reject: 0, revise: 0, total: 0 });
      const summaryByAbstract = new Map<string, ReturnType<typeof emptySummary>>();
      for (const r of submittedReviews) {
        const s = summaryByAbstract.get(r.abstractId) ?? emptySummary();
        s.total += 1;
        if (r.recommendation === "accept") s.accept += 1;
        else if (r.recommendation === "reject") s.reject += 1;
        else if (r.recommendation === "revise") s.revise += 1;
        summaryByAbstract.set(r.abstractId, s);
      }

      const decisionByAbstract = new Map(decisionRows.map((d) => [d.decision.abstractId, d]));
      return rows.map((r) => {
        const isOwn = own.has(r.id);
        // A chair's own abstract is shown as its author would see it: no reviews, and a decision only once released.
        const found =
          isOwn && !decisionByAbstract.get(r.id)?.releasedAt
            ? undefined
            : decisionByAbstract.get(r.id);
        const decisionRow = found?.decision;
        const summary = isOwn ? emptySummary() : (summaryByAbstract.get(r.id) ?? emptySummary());
        return {
          id: r.id,
          title: r.title,
          status: r.status,
          submittedAt: r.submittedAt,
          presentationPreference: r.presentationPreference,
          authorNames: namesByAbstract.get(r.id) ?? [],
          // A chair's own abstract: another chair or an admin decides it.
          own: isOwn,
          reviewCount: summary.total,
          // The mean of its reviews' total scores (each review's criterion scores added); null with none scored.
          averageScore: isOwn ? null : (averageByAbstract.get(r.id) ?? null),
          recommendationSummary: {
            accept: summary.accept,
            reject: summary.reject,
            revise: summary.revise,
          },
          decision: decisionRow
            ? {
                outcome: decisionRow.outcome,
                presentationType: decisionRow.presentationType,
                decisionMessage: decisionRow.decisionMessage,
                decidedAt: decisionRow.decidedAt,
                notifyState: decisionRow.notifyState,
                notifiedAt: decisionRow.notifiedAt,
                released: !!found?.releasedAt,
              }
            : null,
        };
      });
    },

    // One abstract's decision, for the chair or the abstract's own submitter. The author sees their own
    // decision only once it is released; the visibility rule lives here, not only in the UI. Returns null
    // when no decision has been recorded (or, for the author, released).
    async getForAbstract(actor: Actor, abstractId: string) {
      const abs = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, abstractId),
      });
      if (!abs) throw new NotFoundError();
      // A chair who wrote or submitted it reads it as its author does: only once released.
      const asChair = await chairsAbstract(db, actor, abs);
      if (!asChair && abs.submitterId !== actor.userId) {
        throw new ForbiddenError();
      }
      // The decision and whether it is released, read together: an author never gets one that was changed and not yet
      // released again.
      const [found] = await db
        .select({ row: schema.decision, released: schema.decisionRelease.abstractId })
        .from(schema.decision)
        .leftJoin(
          schema.decisionRelease,
          eq(schema.decisionRelease.abstractId, schema.decision.abstractId),
        )
        .where(eq(schema.decision.abstractId, abstractId));
      if (!found || (!asChair && !found.released)) return null;
      const { row } = found;
      return {
        outcome: row.outcome,
        presentationType: row.presentationType,
        decisionMessage: row.decisionMessage,
        decidedAt: row.decidedAt,
        notifyState: row.notifyState,
        notifiedAt: row.notifiedAt,
      };
    },

    // The released decisions on the actor's own abstracts, by abstract id, in one query: the author's list
    // page reads these instead of one getForAbstract per row. Ownership and release are the joins, so no
    // other author's and no staged decision can come back; the fields are getForAbstract's.
    async listForMine(actor: Actor) {
      const rows = await db
        .select({
          abstractId: schema.decision.abstractId,
          outcome: schema.decision.outcome,
          presentationType: schema.decision.presentationType,
          decisionMessage: schema.decision.decisionMessage,
          decidedAt: schema.decision.decidedAt,
          notifyState: schema.decision.notifyState,
          notifiedAt: schema.decision.notifiedAt,
        })
        .from(schema.decision)
        .innerJoin(schema.abstract, eq(schema.abstract.id, schema.decision.abstractId))
        .innerJoin(
          schema.decisionRelease,
          eq(schema.decisionRelease.abstractId, schema.decision.abstractId),
        )
        .where(eq(schema.abstract.submitterId, actor.userId));
      return new Map(rows.map(({ abstractId, ...decision }) => [abstractId, decision]));
    },

    // Chair/admin removes a decision, staged or released, for corrections. Clearing a released one undoes what the
    // release did: the abstract goes back to under_review when reviewers are assigned, otherwise to submitted, without the
    // decided format, and leaves the program. A staged one had changed nothing, so nothing else changes. All of it is
    // decided in the statements, so a withdrawal or a release that lands first is not undone.
    async clearDecision(actor: Actor, abstractId: string) {
      const abs = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, abstractId),
      });
      if (!abs) throw new NotFoundError();
      if (!isChair(actor, abs.editionId)) throw new ForbiddenError();
      await refuseOwnAbstract(db, actor, abs.id, "clear the decision of");
      // Clearing a released decision takes the acceptance and the format back.
      if (await isReleased(db, abstractId)) await assertResultStands(db, abs);

      await db.batch([
        db
          .update(schema.abstract)
          .set({
            status: sql`CASE WHEN EXISTS (SELECT 1 FROM review_assignment WHERE abstract_id = ${abstractId}) THEN 'under_review' ELSE 'submitted' END`,
            // An archived abstract whose decision had no format keeps its own.
            format: sql`CASE WHEN EXISTS (SELECT 1 FROM decision WHERE abstract_id = ${abstractId} AND presentation_type IS NOT NULL) THEN NULL ELSE ${schema.abstract.format} END`,
          })
          .where(
            and(
              eq(schema.abstract.id, abstractId),
              inArray(schema.abstract.status, ["accepted", "rejected", "revise"]),
              sql`EXISTS (SELECT 1 FROM decision_release WHERE abstract_id = ${abstractId})`,
            ),
          ),
        db
          .delete(schema.programItem)
          .where(
            and(
              eq(schema.programItem.abstractId, abstractId),
              sql`EXISTS (SELECT 1 FROM abstract WHERE id = ${abstractId} AND status IN ('submitted', 'under_review'))`,
            ),
          ),
        db.delete(schema.decision).where(eq(schema.decision.abstractId, abstractId)),
        db.delete(schema.decisionRelease).where(eq(schema.decisionRelease.abstractId, abstractId)),
      ]);

      return { abstractId };
    },
  };
}
