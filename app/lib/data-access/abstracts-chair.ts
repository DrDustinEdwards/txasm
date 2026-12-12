import { and, desc, eq, ne } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { ownAbstractIds } from "./own-abstract";
import { type Actor, type DB, ForbiddenError, isChair } from "./core";

// The chair's side of the abstract list: what each submitted abstract has, for the dashboard and the review pages.
export function createAbstractsChair(db: DB) {
  return {
    async listForEdition(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const { rows, ids, namesByAbstract } = await submittedAbstracts(db, editionId);
      if (rows.length === 0) return [];

      // Three reads of the same abstracts, side by side rather than one trip after another.
      const [assignments, submittedReviews, own] = await Promise.all([
        db
          .select({ abstractId: schema.reviewAssignment.abstractId })
          .from(schema.reviewAssignment)
          .where(inList(schema.reviewAssignment.abstractId, ids)),
        db
          .select({ abstractId: schema.review.abstractId })
          .from(schema.review)
          .where(and(inList(schema.review.abstractId, ids), eq(schema.review.status, "submitted"))),
        ownAbstractIds(db, actor, ids),
      ]);

      const assignmentCount = new Map<string, number>();
      for (const a of assignments) {
        assignmentCount.set(a.abstractId, (assignmentCount.get(a.abstractId) ?? 0) + 1);
      }
      const reviewCount = new Map<string, number>();
      for (const r of submittedReviews) {
        reviewCount.set(r.abstractId, (reviewCount.get(r.abstractId) ?? 0) + 1);
      }

      return rows.map((r) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        submittedAt: r.submittedAt,
        authorNames: namesByAbstract.get(r.id) ?? [],
        // A chair's own abstract: another chair or an admin assigns its reviewers.
        own: own.has(r.id),
        // The reviewers and reviews of a chair's own abstract are not theirs to see.
        assignmentCount: own.has(r.id) ? 0 : (assignmentCount.get(r.id) ?? 0),
        reviewCount: own.has(r.id) ? 0 : (reviewCount.get(r.id) ?? 0),
      }));
    },
  };
}

// Every abstract of a meeting that is no longer a draft, newest submission
// first, with its author names in order: the rows the chair's dashboard and the
// decisions page both start from. Does not gate; callers check isChair.
export async function submittedAbstracts(db: DB, editionId: string) {
  const submitted = and(
    eq(schema.abstract.editionId, editionId),
    ne(schema.abstract.status, "draft"),
  );
  // The abstracts and their authors together: the authors by their abstracts' meeting, so neither waits on the other.
  const [rows, authors] = await Promise.all([
    db
      .select()
      .from(schema.abstract)
      .where(submitted)
      .orderBy(desc(schema.abstract.submittedAt), desc(schema.abstract.createdAt)),
    db
      .select({
        abstractId: schema.author.abstractId,
        firstName: schema.author.firstName,
        lastName: schema.author.lastName,
      })
      .from(schema.author)
      .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
      .where(submitted)
      .orderBy(schema.author.ordinal),
  ]);
  const ids = rows.map((r) => r.id);
  const namesByAbstract = new Map<string, string[]>();
  for (const a of authors) {
    const name = `${a.firstName} ${a.lastName}`.trim();
    const list = namesByAbstract.get(a.abstractId) ?? [];
    if (name) list.push(name);
    namesByAbstract.set(a.abstractId, list);
  }
  return { rows, ids, namesByAbstract };
}
