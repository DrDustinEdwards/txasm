import { and, asc, desc, eq, ne } from "drizzle-orm";
import * as schema from "../../db/schema";
import { type Actor, type DB, ForbiddenError, isChair, isReviewer, NotFoundError } from "./core";
import { deadlinePassed as pastDeadline } from "../format";
import { ownAbstractIds, refuseOwnAbstract } from "./own-abstract";

// What a reviewer reads of their own assignments, and what a chair reads of a meeting's reviews. Nothing here writes.
export function createReviewReads(db: DB) {
  return {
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
      // A withdrawn abstract is out of the reviewer's reach, as it is in their list.
      if (!abs || abs.status === "withdrawn") throw new NotFoundError();

      const [edition, topic] = await Promise.all([
        db.query.edition.findFirst({ where: eq(schema.edition.id, assignment.editionId) }),
        abs.categoryId
          ? db.query.abstractCategory.findFirst({
              columns: { name: true },
              where: eq(schema.abstractCategory.id, abs.categoryId),
            })
          : undefined,
      ]);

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
      const deadlinePassed = !!deadline && pastDeadline(deadline);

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
          // What the reviewer weighs the abstract against: its level and its topic.
          level: abs.level,
          topic: topic?.name ?? null,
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
              submittedAt: existing.submittedAt?.getTime() ?? 0,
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
          reviewDeadline: schema.edition.reviewDeadline,
          reviewStatus: schema.review.status,
        })
        .from(schema.reviewAssignment)
        .innerJoin(schema.abstract, eq(schema.reviewAssignment.abstractId, schema.abstract.id))
        .innerJoin(schema.edition, eq(schema.reviewAssignment.editionId, schema.edition.id))
        .leftJoin(schema.review, eq(schema.review.assignmentId, schema.reviewAssignment.id))
        .where(
          and(
            eq(schema.reviewAssignment.reviewerId, actor.userId),
            // An abstract the author withdrew is not the reviewer's to read any more.
            ne(schema.abstract.status, "withdrawn"),
          ),
        )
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
          reviewDeadline: r.reviewDeadline,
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
      // Who reviews a chair's own abstract is not shown to them.
      const own = await ownAbstractIds(db, actor, [...new Set(rows.map((r) => r.abstractId))]);
      return rows
        .filter((r) => !own.has(r.abstractId))
        .map((r) => ({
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
      // A chair's own abstract is read by another chair or an admin: its reviews, confidential comments included, are not theirs.
      await refuseOwnAbstract(db, actor, abstractId, "read the reviews of");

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
  };
}
