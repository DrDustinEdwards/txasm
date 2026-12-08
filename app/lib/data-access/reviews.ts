import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import { inList, chunked, rowsPerInsert } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { isEmptyRichText } from "capsomer/behavior/rich-text-field";
import { sanitizeBody } from "../richtext";
import { CONFLICT_REASONS, type ConflictReason, REVIEW_RECOMMENDATIONS } from "../vocab";
import {
  type Actor,
  AlreadyExistsError,
  ConflictOfInterestError,
  type DB,
  DeadlinePassedError,
  ForbiddenError,
  isChair,
  isReviewer,
  isUniqueViolation,
  NotFoundError,
  ValidationError,
} from "./core";

export interface ReviewSubmission {
  assignmentId: string;
  recommendation: "accept" | "reject" | "revise";
  scores: Array<{ criterionId: string; score: number }>;
  overallComment?: string;
  confidentialComment?: string;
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

export function createReviews(db: DB) {
  return {
    // Chair/admin only. Conflict of interest enforced at assignment time:
    // the reviewer cannot be an author of the abstract (by account or email),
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

      const reviewerRow = await db.query.user.findFirst({
        where: eq(schema.user.id, input.reviewerId),
      });
      if (!reviewerRow) throw new NotFoundError("reviewer not found");

      const authors = await db
        .select({ userId: schema.author.userId, email: schema.author.email })
        .from(schema.author)
        .where(eq(schema.author.abstractId, input.abstractId));

      const isOwnAuthor =
        abs.submitterId === input.reviewerId ||
        authors.some(
          (a) =>
            a.userId === input.reviewerId ||
            (!!a.email && a.email.toLowerCase() === reviewerRow.email.toLowerCase()),
        );
      if (isOwnAuthor) throw new ConflictOfInterestError("reviewer is an author");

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
        const [created] = await db
          .insert(schema.reviewAssignment)
          .values({
            editionId: abs.editionId,
            abstractId: input.abstractId,
            reviewerId: input.reviewerId,
            assignedById: actor.userId,
            dueAt: input.dueAt,
          })
          .returning();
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
    // no rubric, so input.scores is normally empty; the validation still holds
    // for any score that is sent. Editing is allowed until the review deadline.
    async submit(actor: Actor, input: ReviewSubmission) {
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
      if (edition?.reviewDeadline && Date.now() > edition.reviewDeadline.getTime()) {
        throw new DeadlinePassedError("The review deadline has passed.");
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
      for (const s of input.scores) {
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
            input.scores.map((s) => s.criterionId),
          ),
        );
      const byId = new Map(criteria.map((c) => [c.id, c]));
      for (const s of input.scores) {
        const c = byId.get(s.criterionId);
        if (!c || c.editionId !== assignment.editionId) {
          throw new ForbiddenError("score for unknown criterion");
        }
        if (s.score < c.scaleMin || s.score > c.scaleMax) {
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
      await db.batch([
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
        ...chunked(input.scores, rowsPerInsert(4)).map((part) =>
          db
            .insert(schema.reviewScore)
            .values(part.map((s) => ({ reviewId, criterionId: s.criterionId, score: s.score }))),
        ),
        db
          .update(schema.reviewAssignment)
          .set({ status: "completed" })
          .where(eq(schema.reviewAssignment.id, assignment.id)),
      ]);

      return { id: reviewId };
    },

    // The one assignment the acting reviewer owns, with the abstract to read and
    // any review already started, for the review form. Scoped to the owner: a
    // reviewer who does not own the assignment is forbidden. The reviewer sees
    // their own confidential comment because they wrote it.
    async getAssignmentForReview(actor: Actor, assignmentId: string) {
      const assignment = await db.query.reviewAssignment.findFirst({
        where: eq(schema.reviewAssignment.id, assignmentId),
      });
      if (!assignment) throw new NotFoundError();
      if (assignment.reviewerId !== actor.userId || !isReviewer(actor, assignment.editionId)) {
        throw new ForbiddenError();
      }

      const abs = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, assignment.abstractId),
      });
      if (!abs) throw new NotFoundError();

      const edition = await db.query.edition.findFirst({
        where: eq(schema.edition.id, assignment.editionId),
      });

      const authorRows = await db
        .select({
          firstName: schema.author.firstName,
          lastName: schema.author.lastName,
        })
        .from(schema.author)
        .where(eq(schema.author.abstractId, abs.id))
        .orderBy(schema.author.ordinal);

      const existing = await db.query.review.findFirst({
        where: eq(schema.review.assignmentId, assignmentId),
      });

      const deadline = edition?.reviewDeadline ?? null;
      const deadlinePassed = !!deadline && Date.now() > deadline.getTime();

      // Reviews are blind until the reviewer has submitted their own: then the other submitted reviews of
      // this abstract come back, recommendation and shared comment only, never the confidential comment.
      const otherReviews =
        existing?.status === "submitted"
          ? await db
              .select({
                id: schema.review.id,
                reviewerName: schema.user.name,
                recommendation: schema.review.recommendation,
                overallComment: schema.review.overallComment,
              })
              .from(schema.review)
              .innerJoin(schema.user, eq(schema.review.reviewerId, schema.user.id))
              .where(
                and(
                  eq(schema.review.abstractId, abs.id),
                  eq(schema.review.status, "submitted"),
                  ne(schema.review.id, existing.id),
                ),
              )
              .orderBy(asc(schema.review.submittedAt))
          : [];

      return {
        otherReviews,
        assignment: {
          id: assignment.id,
          status: assignment.status,
          dueAt: assignment.dueAt,
        },
        edition: {
          id: assignment.editionId,
          name: edition?.name ?? "",
          reviewDeadline: deadline,
          deadlinePassed,
        },
        abstract: {
          id: abs.id,
          title: abs.title,
          background: abs.background ?? "",
          methods: abs.methods ?? "",
          results: abs.results ?? "",
          conclusions: abs.conclusions ?? "",
          bodyText: abs.bodyText ?? "",
          presentationPreference: abs.presentationPreference,
        },
        authors: authorRows.map((a) => ({
          firstName: a.firstName,
          lastName: a.lastName,
        })),
        review: existing
          ? {
              recommendation: existing.recommendation,
              overallComment: existing.overallComment ?? "",
              confidentialComment: existing.confidentialComment ?? "",
              status: existing.status,
            }
          : null,
      };
    },

    async listAssignedAll(actor: Actor) {
      const rows = await db
        .select({
          assignmentId: schema.reviewAssignment.id,
          status: schema.reviewAssignment.status,
          dueAt: schema.reviewAssignment.dueAt,
          abstractId: schema.abstract.id,
          title: schema.abstract.title,
          editionId: schema.edition.id,
          editionName: schema.edition.name,
          reviewStatus: schema.review.status,
        })
        .from(schema.reviewAssignment)
        .innerJoin(schema.abstract, eq(schema.reviewAssignment.abstractId, schema.abstract.id))
        .innerJoin(schema.edition, eq(schema.reviewAssignment.editionId, schema.edition.id))
        .leftJoin(schema.review, eq(schema.review.assignmentId, schema.reviewAssignment.id))
        .where(eq(schema.reviewAssignment.reviewerId, actor.userId))
        .orderBy(desc(schema.reviewAssignment.assignedAt));
      // An assignment outlives a revoked grant, so only the meetings the person still reviews are listed.
      return rows
        .filter((r) => isReviewer(actor, r.editionId))
        .map((r) => ({
          assignmentId: r.assignmentId,
          status: r.status,
          dueAt: r.dueAt,
          abstractId: r.abstractId,
          title: r.title,
          editionId: r.editionId,
          editionName: r.editionName,
          reviewSubmitted: r.reviewStatus === "submitted",
        }));
    },

    // Chair/admin view: every assignment in the meeting with the reviewer's name
    // and whether their review is submitted. Powers the assignment screen's list
    // of who is on each abstract. Confidential comments are never included here.
    async listAssignmentsForEdition(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const rows = await db
        .select({
          assignmentId: schema.reviewAssignment.id,
          abstractId: schema.reviewAssignment.abstractId,
          reviewerId: schema.reviewAssignment.reviewerId,
          reviewerName: schema.user.name,
          reviewerEmail: schema.user.email,
          status: schema.reviewAssignment.status,
          reviewStatus: schema.review.status,
        })
        .from(schema.reviewAssignment)
        .innerJoin(schema.user, eq(schema.reviewAssignment.reviewerId, schema.user.id))
        .leftJoin(schema.review, eq(schema.review.assignmentId, schema.reviewAssignment.id))
        .where(eq(schema.reviewAssignment.editionId, editionId))
        .orderBy(asc(schema.user.email));
      return rows.map((r) => ({
        assignmentId: r.assignmentId,
        abstractId: r.abstractId,
        reviewerId: r.reviewerId,
        reviewerName: r.reviewerName,
        reviewerEmail: r.reviewerEmail,
        status: r.status,
        reviewSubmitted: r.reviewStatus === "submitted",
      }));
    },

    // Chair/admin only: all submitted reviews for one abstract, both comments
    // included, for the chair to read before deciding. Reviewers never reach
    // this; the confidential comment is chair/admin only.
    async listForAbstract(actor: Actor, abstractId: string) {
      const abs = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, abstractId),
      });
      if (!abs) throw new NotFoundError();
      if (!isChair(actor, abs.editionId)) throw new ForbiddenError();

      return db
        .select({
          id: schema.review.id,
          reviewerName: schema.user.name,
          reviewerEmail: schema.user.email,
          recommendation: schema.review.recommendation,
          overallComment: schema.review.overallComment,
          confidentialComment: schema.review.confidentialComment,
          submittedAt: schema.review.submittedAt,
        })
        .from(schema.review)
        .innerJoin(schema.user, eq(schema.review.reviewerId, schema.user.id))
        .where(and(eq(schema.review.abstractId, abstractId), eq(schema.review.status, "submitted")))
        .orderBy(asc(schema.user.email));
    },

    async unassign(actor: Actor, input: { assignmentId: string }) {
      const assignment = await db.query.reviewAssignment.findFirst({
        where: eq(schema.reviewAssignment.id, input.assignmentId),
      });
      if (!assignment) throw new NotFoundError();
      if (!isChair(actor, assignment.editionId)) throw new ForbiddenError();
      await refuseIfSubmitted(db, input.assignmentId, "Unassign");
      await db
        .delete(schema.reviewAssignment)
        .where(
          and(
            eq(schema.reviewAssignment.id, input.assignmentId),
            noSubmittedReview(input.assignmentId),
          ),
        );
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
