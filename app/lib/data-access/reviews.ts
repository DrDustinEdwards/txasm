import { and, eq, sql } from "drizzle-orm";
import { inList, chunked, rowsPerInsert, isUniqueViolation } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { isEmptyRichText } from "capsomer/behavior/rich-text-field";
import { sanitizeBody } from "../richtext";
import { CONFLICT_REASONS, type ConflictReason, REVIEW_RECOMMENDATIONS } from "../vocab";
import { abstractsTiedTo, refuseOwnAbstract, TIED_REVIEWER } from "./own-abstract";
import { isReleased } from "./decision-release";
import { createReviewReads } from "./reviews-read";
import {
  type Actor,
  AlreadyExistsError,
  ConflictOfInterestError,
  type DB,
  DeadlinePassedError,
  ForbiddenError,
  isChair,
  isReviewer,
  NotFoundError,
  ValidationError,
} from "./core";
import { deadlinePassed } from "../format";

export interface ReviewSubmission {
  assignmentId: string;
  recommendation: "accept" | "reject" | "revise";
  /** Rubric scores. The review form runs no rubric and sends none; the check below holds for any that are sent. */
  scores?: Array<{ criterionId: string; score: number }>;
  overallComment?: string;
  confidentialComment?: string;
  /** When the review the page was showing was last sent (ms), 0 for none yet; a different saved review is refused. */
  basedOn?: number;
}

// review.assignment_id cascades, so deleting an assignment deletes its review. A submitted review is a record the
// chairs decided on, so it is never deleted as a side effect.
async function refuseIfSubmitted(db: DB, assignmentId: string, what: string) {
  const submitted = await db.query.review.findFirst({
    columns: { id: true },
    where: and(eq(schema.review.assignmentId, assignmentId), eq(schema.review.status, "submitted")),
  });
  if (submitted) {
    throw new ValidationError(`${what} would delete a review that was already submitted.`);
  }
}

// The delete's own guard against a review submitted after the check above ran: the row goes only while no submitted
// review hangs on it (review.assignment_id cascades).
const noSubmittedReview = (assignmentId: string) =>
  sql`NOT EXISTS (SELECT 1 FROM review WHERE assignment_id = ${assignmentId} AND status = 'submitted')`;

const isTied = async (db: DB, reviewerId: string, abstractId: string) =>
  (await abstractsTiedTo(db, reviewerId, [abstractId])).has(abstractId);

export function createReviews(db: DB) {
  return {
    // Chair/admin only. Conflict of interest enforced at assignment time:
    // the reviewer cannot be the abstract's submitter, an author or its mentor (abstractsTiedTo),
    // and any declared review_conflict blocks the assignment.
    async assignReviewer(
      actor: Actor,
      input: { abstractId: string; reviewerId: string; dueAt?: Date; editionId?: string },
    ) {
      const abs = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, input.abstractId),
      });
      // An abstract of another meeting is not found on this meeting's page.
      if (!abs || (input.editionId !== undefined && abs.editionId !== input.editionId))
        throw new NotFoundError();
      if (!isChair(actor, abs.editionId)) throw new ForbiddenError();
      if (abs.status === "draft" || abs.status === "withdrawn") {
        throw new ValidationError(
          abs.status === "withdrawn"
            ? "The author withdrew this abstract."
            : "This abstract has not been submitted.",
        );
      }
      await refuseOwnAbstract(db, actor, abs.id, "assign reviewers to");

      const reviewerRow = await db.query.user.findFirst({
        where: eq(schema.user.id, input.reviewerId),
      });
      if (!reviewerRow) throw new NotFoundError("reviewer not found");

      if (await isTied(db, input.reviewerId, abs.id)) {
        throw new ConflictOfInterestError(TIED_REVIEWER);
      }

      const declared = await db.query.reviewConflict.findFirst({
        where: and(
          eq(schema.reviewConflict.abstractId, input.abstractId),
          eq(schema.reviewConflict.reviewerId, input.reviewerId),
        ),
      });
      if (declared) throw new ConflictOfInterestError(declared.reason);

      // Only someone holding an active reviewer grant for this meeting: the picker on the page is a convenience, not the rule.
      const grant = await db.query.roleGrant.findFirst({
        columns: { id: true },
        where: and(
          eq(schema.roleGrant.userId, input.reviewerId),
          eq(schema.roleGrant.editionId, abs.editionId),
          eq(schema.roleGrant.role, "reviewer"),
          eq(schema.roleGrant.status, "active"),
        ),
      });
      if (!grant) throw new ValidationError("That person is not a reviewer for this meeting.");

      try {
        // One batch, so an assignment is never left on an abstract that did not move with it. A submitted abstract with
        // a reviewer is under review, the same as when the author submits one that has a reviewer.
        const [[created]] = await db.batch([
          db
            .insert(schema.reviewAssignment)
            .values({
              editionId: abs.editionId,
              abstractId: input.abstractId,
              reviewerId: input.reviewerId,
              assignedById: actor.userId,
              dueAt: input.dueAt,
            })
            .returning(),
          db
            .update(schema.abstract)
            .set({ status: "under_review" })
            .where(
              and(
                eq(schema.abstract.id, input.abstractId),
                eq(schema.abstract.status, "submitted"),
              ),
            ),
        ]);
        return created;
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AlreadyExistsError("That reviewer is already assigned to this abstract.");
        }
        throw error;
      }
    },

    // The reviewer who owns the assignment submits the review. Scores are
    // validated against each criterion's min/max before write. This phase runs
    // no rubric, so the form sends no scores; the validation still holds
    // for any score that is sent. Editing is allowed until the review deadline.
    async submit(actor: Actor, input: ReviewSubmission) {
      const scores = input.scores ?? [];
      const assignment = await db.query.reviewAssignment.findFirst({
        where: eq(schema.reviewAssignment.id, input.assignmentId),
      });
      if (!assignment) throw new NotFoundError();
      if (assignment.reviewerId !== actor.userId || !isReviewer(actor, assignment.editionId)) {
        throw new ForbiddenError();
      }

      if (!REVIEW_RECOMMENDATIONS.includes(input.recommendation)) {
        throw new ValidationError("Choose a recommendation.");
      }

      // The authors or the mentor may have changed since the reviewer was assigned.
      if (await isTied(db, assignment.reviewerId, assignment.abstractId)) {
        throw new ConflictOfInterestError(
          "You are an author or the mentor of this abstract, so you cannot review it.",
        );
      }
      // An assignment made in the moment before a conflict was declared still cannot be reviewed.
      const declared = await db.query.reviewConflict.findFirst({
        columns: { reason: true },
        where: and(
          eq(schema.reviewConflict.abstractId, assignment.abstractId),
          eq(schema.reviewConflict.reviewerId, assignment.reviewerId),
        ),
      });
      if (declared) throw new ConflictOfInterestError(declared.reason);

      const edition = await db.query.edition.findFirst({
        where: eq(schema.edition.id, assignment.editionId),
      });
      if (edition?.reviewDeadline && deadlinePassed(edition.reviewDeadline)) {
        throw new DeadlinePassedError("The review deadline has passed.");
      }
      // The author has been sent the decision, and with it the comments it rests on.
      if (await isReleased(db, assignment.abstractId)) {
        throw new DeadlinePassedError(
          "The decision on this abstract has been released, so its review can no longer change.",
        );
      }
      // A review of a draft or withdrawn abstract is not a review of anything.
      const reviewed = await db.query.abstract.findFirst({
        columns: { status: true },
        where: eq(schema.abstract.id, assignment.abstractId),
      });
      if (!reviewed || reviewed.status === "draft" || reviewed.status === "withdrawn") {
        throw new ValidationError("This abstract is not open for review.");
      }
      const seen = new Set<string>();
      for (const s of scores) {
        if (!Number.isInteger(s.score)) throw new ValidationError("Each score is a whole number.");
        if (seen.has(s.criterionId)) throw new ValidationError("Score each criterion once.");
        seen.add(s.criterionId);
      }

      const criteria = await db
        .select()
        .from(schema.rubricCriterion)
        .where(
          inList(
            schema.rubricCriterion.id,
            scores.map((s) => s.criterionId),
          ),
        );
      const byId = new Map(criteria.map((c) => [c.id, c]));
      for (const s of scores) {
        const c = byId.get(s.criterionId);
        if (!c || c.editionId !== assignment.editionId) {
          throw new ForbiddenError("score for unknown criterion");
        }
        if (!Number.isInteger(s.score) || s.score < c.scaleMin || s.score > c.scaleMax) {
          throw new ForbiddenError("score out of range");
        }
      }

      // Comments follow the abstract body allowlist (em, sup, sub); everything
      // else is stripped to plain text. An empty comment stores null.
      const overall = input.overallComment ? sanitizeBody(input.overallComment) : null;
      const confidential = input.confidentialComment
        ? sanitizeBody(input.confidentialComment)
        : null;

      // One review per assignment: update the existing row or insert a new one.
      const existing = await db.query.review.findFirst({
        where: eq(schema.review.assignmentId, assignment.id),
      });
      // Two windows open on one review: the second to send does not quietly replace what the first sent.
      if (
        input.basedOn !== undefined &&
        (existing?.submittedAt?.getTime() ?? 0) !== input.basedOn
      ) {
        throw new ValidationError(
          "This review was changed in another window. Reload the page to see the latest, then send again.",
        );
      }
      const reviewId = existing?.id ?? crypto.randomUUID();
      const reviewFields = {
        recommendation: input.recommendation,
        overallComment: overall && !isEmptyRichText(overall) ? overall : null,
        confidentialComment: confidential && !isEmptyRichText(confidential) ? confidential : null,
        status: "submitted" as const,
        submittedAt: new Date(),
      };

      // The review, its scores (replaced as a set; with no rubric this phase, zero scores) and
      // the assignment's status are one db.batch, which D1 runs as a transaction: a failure
      // leaves no review without its scores. Every authorization check is above.
      // Sent meanwhile from another window, or released: the batch fails whole instead of writing over it.
      const moved = db
        .update(schema.reviewAssignment)
        .set({ status: sql`NULL` })
        .where(
          and(
            eq(schema.reviewAssignment.id, assignment.id),
            sql`(EXISTS (SELECT 1 FROM decision_release WHERE abstract_id = ${assignment.abstractId})
              OR coalesce((SELECT submitted_at FROM review WHERE assignment_id = ${assignment.id}), 0)
                <> ${existing?.submittedAt?.getTime() ?? 0})`,
          ),
        );
      const writes = db.batch([
        moved,
        existing
          ? db.update(schema.review).set(reviewFields).where(eq(schema.review.id, existing.id))
          : db.insert(schema.review).values({
              id: reviewId,
              assignmentId: assignment.id,
              editionId: assignment.editionId,
              abstractId: assignment.abstractId,
              reviewerId: actor.userId,
              ...reviewFields,
            }),
        db.delete(schema.reviewScore).where(eq(schema.reviewScore.reviewId, reviewId)),
        // A score row binds 4 columns (id, review_id, criterion_id, score).
        ...chunked(scores, rowsPerInsert(4)).map((part) =>
          db
            .insert(schema.reviewScore)
            .values(part.map((s) => ({ reviewId, criterionId: s.criterionId, score: s.score }))),
        ),
        db
          .update(schema.reviewAssignment)
          .set({ status: "completed" })
          .where(eq(schema.reviewAssignment.id, assignment.id)),
      ]);
      try {
        await writes;
      } catch (error) {
        const cause = error instanceof Error ? `${error.message} ${String(error.cause)}` : "";
        if (!/NOT NULL constraint failed: review_assignment\.status/i.test(cause)) throw error;
        throw new ValidationError(
          "This review was changed or its decision released while you were sending. Reload the page to see the latest.",
        );
      }

      return { id: reviewId };
    },

    ...createReviewReads(db),

    async unassign(actor: Actor, input: { assignmentId: string }) {
      const assignment = await db.query.reviewAssignment.findFirst({
        where: eq(schema.reviewAssignment.id, input.assignmentId),
      });
      if (!assignment) throw new NotFoundError();
      if (!isChair(actor, assignment.editionId)) throw new ForbiddenError();
      await refuseOwnAbstract(db, actor, assignment.abstractId, "unassign reviewers from");
      await refuseIfSubmitted(db, input.assignmentId, "Unassign");
      const removed = await db
        .delete(schema.reviewAssignment)
        .where(
          and(
            eq(schema.reviewAssignment.id, input.assignmentId),
            noSubmittedReview(input.assignmentId),
          ),
        )
        .returning({ id: schema.reviewAssignment.id });
      if (removed.length === 0) {
        throw new ValidationError(
          "The review was submitted or the reviewer already removed just now. Reload the page.",
        );
      }
      return { id: input.assignmentId };
    },

    // The acting reviewer records a conflict on an abstract. Recording it removes
    // any existing assignment and, through assignReviewer's declared-conflict
    // check, blocks a future one. The actor must be a reviewer in that meeting.
    async declareConflict(
      actor: Actor,
      input: { abstractId: string; reason: string; note?: string },
    ) {
      const abs = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, input.abstractId),
      });
      if (!abs) throw new NotFoundError();
      if (!isReviewer(actor, abs.editionId)) {
        throw new ForbiddenError("Only a reviewer in this meeting can declare a conflict.");
      }
      if (!CONFLICT_REASONS.includes(input.reason as ConflictReason)) {
        throw new ValidationError("Choose a reason for the conflict.");
      }
      // Removing the assignment would delete a submitted review with its scores.
      const own = await db.query.reviewAssignment.findFirst({
        where: and(
          eq(schema.reviewAssignment.abstractId, input.abstractId),
          eq(schema.reviewAssignment.reviewerId, actor.userId),
        ),
      });
      if (own) await refuseIfSubmitted(db, own.id, "Declaring a conflict");

      // One batch: the conflict is recorded and the assignment removed together, so no assignment is left standing beside a declared conflict.
      await db.batch([
        db
          .insert(schema.reviewConflict)
          .values({
            editionId: abs.editionId,
            abstractId: input.abstractId,
            reviewerId: actor.userId,
            reason: input.reason as ConflictReason,
            note: input.note?.trim() || null,
            declaredById: actor.userId,
          })
          .onConflictDoNothing(),
        db
          .delete(schema.reviewAssignment)
          .where(
            and(
              eq(schema.reviewAssignment.abstractId, input.abstractId),
              eq(schema.reviewAssignment.reviewerId, actor.userId),
              own ? noSubmittedReview(own.id) : undefined,
            ),
          ),
      ]);

      return { ok: true };
    },
  };
}
