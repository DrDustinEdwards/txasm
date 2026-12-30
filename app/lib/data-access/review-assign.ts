import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { MAX_REVIEWERS } from "../vocab";
import { assignReviews } from "./chair-tools";
import { type Actor, type DB, ForbiddenError, isChair, ValidationError } from "./core";
import { entryFacts, recordedInstitutions } from "./judging-facts";
import { pairKey, planAssignments } from "./judging-model";
import { identitiesOf, ownAbstractIds } from "./own-abstract";

/** The meeting's active reviewers, each with who they are and the schools on their registration and person record. */
async function loadReviewers(db: DB, editionId: string) {
  const rows = await db
    .select({
      userId: schema.user.id,
      email: schema.user.email,
      registered: schema.registration.institution,
    })
    .from(schema.roleGrant)
    .innerJoin(schema.user, eq(schema.user.id, schema.roleGrant.userId))
    .leftJoin(
      schema.registration,
      and(
        eq(schema.registration.editionId, editionId),
        eq(schema.registration.email, sql`lower(${schema.user.email})`),
        // Only their own registration: a school someone else typed beside their address is not theirs.
        eq(schema.registration.registeredById, schema.user.id),
      ),
    )
    .where(
      and(
        eq(schema.roleGrant.editionId, editionId),
        eq(schema.roleGrant.role, "reviewer"),
        eq(schema.roleGrant.status, "active"),
      ),
    )
    .orderBy(schema.user.email);
  const identities = await identitiesOf(
    db,
    rows.map((row) => row.email),
  );
  const recorded = await recordedInstitutions(db, identities);
  return rows.map(({ userId, email, registered }) => {
    const identity = identities.get(email.trim().toLowerCase())!;
    return {
      userId,
      identity,
      institutions: [...(registered ? [registered] : []), ...recorded(identity)],
    };
  });
}

// Assigning reviewers for the whole meeting at once, with the plan the judges are spread by (judging-model.ts).
export function createReviewAssign(db: DB) {
  return {
    /**
     * Brings every submitted abstract that has no decision up to `perAbstract` reviewers, spreading the work evenly.
     * Never a reviewer who is an author, the mentor, or declared a conflict, nor one from the presenter's school unless
     * `sameSchool` allows it. Reviewers already assigned stay, and a chair's own abstracts are left for another chair.
     */
    async auto(
      actor: Actor,
      editionId: string,
      {
        perAbstract,
        most,
        sameSchool = false,
      }: { perAbstract: number; most?: number; sameSchool?: boolean },
    ) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      if (!Number.isInteger(perAbstract) || perAbstract < 1 || perAbstract > MAX_REVIEWERS) {
        throw new ValidationError(
          `Reviewers for each abstract must be a number from 1 to ${MAX_REVIEWERS}.`,
        );
      }
      if (most !== undefined && (!Number.isInteger(most) || most < 1)) {
        throw new ValidationError("The most abstracts for one reviewer must be 1 or more.");
      }
      const [reviewers, waiting, assigned, declared] = await Promise.all([
        loadReviewers(db, editionId),
        db
          .select({
            id: schema.abstract.id,
            submitterId: schema.abstract.submitterId,
            mentorEmail: schema.abstract.mentorEmail,
          })
          .from(schema.abstract)
          .leftJoin(schema.decision, eq(schema.decision.abstractId, schema.abstract.id))
          .where(
            and(
              eq(schema.abstract.editionId, editionId),
              inArray(schema.abstract.status, ["submitted", "under_review"]),
              isNull(schema.decision.id),
            ),
          )
          .orderBy(schema.abstract.submittedAt),
        db
          .select({
            abstractId: schema.reviewAssignment.abstractId,
            judgeId: schema.reviewAssignment.reviewerId,
            status: schema.reviewAssignment.status,
          })
          .from(schema.reviewAssignment)
          .where(eq(schema.reviewAssignment.editionId, editionId)),
        db
          .select({
            abstractId: schema.reviewConflict.abstractId,
            reviewerId: schema.reviewConflict.reviewerId,
          })
          .from(schema.reviewConflict)
          .where(eq(schema.reviewConflict.editionId, editionId)),
      ]);
      if (reviewers.length === 0) throw new ValidationError("This meeting has no reviewers yet.");
      // Someone no longer a reviewer fills a place only with a review they finished: the rest can never be.
      const active = new Set(reviewers.map((r) => r.userId));
      const existing = assigned.filter((a) => a.status === "completed" || active.has(a.judgeId));
      const own = await ownAbstractIds(
        db,
        actor,
        waiting.map((row) => row.id),
      );
      const entries = await entryFacts(
        db,
        waiting.filter((row) => !own.has(row.id)),
      );
      const plan = planAssignments({
        entries,
        judges: sameSchool ? reviewers.map((r) => ({ ...r, institutions: [] })) : reviewers,
        existing,
        declared: new Set(declared.map((row) => pairKey(row.abstractId, row.reviewerId))),
        perEntry: perAbstract,
        most,
      });
      // How many were written, not how many were planned: a pair another chair assigned meanwhile is theirs.
      const written = await assignReviews(
        db,
        actor,
        editionId,
        plan.map(({ abstractId, judgeId }) => ({ abstractId, reviewerId: judgeId })),
      );
      const seats = new Map<string, number>();
      for (const { abstractId } of [...existing, ...plan]) {
        seats.set(abstractId, (seats.get(abstractId) ?? 0) + 1);
      }
      return {
        assigned: written,
        short: entries.filter((entry) => (seats.get(entry.id) ?? 0) < perAbstract).length,
        own: own.size,
      };
    },
  };
}
