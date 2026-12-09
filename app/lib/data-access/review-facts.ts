// What a reviewer reads about an abstract beside its text: its topic, level, oral or poster preference and whether it is in
// the student competition, and who wrote it. A meeting set to hide authors from reviewers sends no author name,
// institution or mentor at all, so none reaches the reviewer's browser.
import { asc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { type Actor, type DB, ForbiddenError, isReviewer, NotFoundError } from "./core";

export interface ReviewPeople {
  /** True when the meeting hides authors from reviewers: the lists below are then empty. */
  hidden: boolean;
  authors: Array<{ firstName: string; lastName: string }>;
  institutions: string[];
  mentor: string | null;
}

/** The authors as a reviewer may see them, or nothing at a meeting that hides them. */
async function peopleOf(db: DB, abstractId: string, hidden: boolean): Promise<ReviewPeople> {
  if (hidden) return { hidden, authors: [], institutions: [], mentor: null };
  const [authors, places, abs] = await Promise.all([
    db
      .select({ firstName: schema.author.firstName, lastName: schema.author.lastName })
      .from(schema.author)
      .where(eq(schema.author.abstractId, abstractId))
      .orderBy(asc(schema.author.ordinal)),
    db
      .select({ institution: schema.affiliation.institution })
      .from(schema.affiliation)
      .where(eq(schema.affiliation.abstractId, abstractId))
      .orderBy(asc(schema.affiliation.ordinal)),
    db.query.abstract.findFirst({
      columns: { mentorName: true },
      where: eq(schema.abstract.id, abstractId),
    }),
  ]);
  return {
    hidden,
    authors,
    institutions: [...new Set(places.map((p) => p.institution))],
    mentor: abs?.mentorName?.trim() || null,
  };
}

export function createReviewFacts(db: DB) {
  return {
    /** The facts and the people for the review page of the acting reviewer's own assignment. */
    async forAssignment(actor: Actor, assignmentId: string) {
      const [row] = await db
        .select({
          reviewerId: schema.reviewAssignment.reviewerId,
          editionId: schema.reviewAssignment.editionId,
          abstractId: schema.abstract.id,
          status: schema.abstract.status,
          level: schema.abstract.level,
          preference: schema.abstract.presentationPreference,
          inCompetition: schema.abstract.inCompetition,
          topic: schema.abstractCategory.name,
          hidden: schema.edition.hideAuthorsFromReviewers,
        })
        .from(schema.reviewAssignment)
        .innerJoin(schema.abstract, eq(schema.abstract.id, schema.reviewAssignment.abstractId))
        .innerJoin(schema.edition, eq(schema.edition.id, schema.reviewAssignment.editionId))
        .leftJoin(
          schema.abstractCategory,
          eq(schema.abstractCategory.id, schema.abstract.categoryId),
        )
        .where(eq(schema.reviewAssignment.id, assignmentId));
      if (!row || row.status === "withdrawn") throw new NotFoundError();
      if (row.reviewerId !== actor.userId || !isReviewer(actor, row.editionId)) {
        throw new ForbiddenError();
      }
      return {
        topic: row.topic,
        level: row.level,
        preference: row.preference,
        inCompetition: row.inCompetition,
        people: await peopleOf(db, row.abstractId, row.hidden),
      };
    },
  };
}
