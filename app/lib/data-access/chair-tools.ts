import { and, eq } from "drizzle-orm";
import { chunked, inList, rowsPerInsert } from "@dustinedwards/site-runtime/d1";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import type { PresentationType } from "../vocab";
import { submittedAbstracts } from "./abstracts-chair";
import { abstractsTiedTo, ownAbstractIds, TIED_REVIEWER } from "./own-abstract";
import {
  type Actor,
  type DB,
  ForbiddenError,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";

const personName = (a: { firstName: string; lastName: string }) =>
  `${a.firstName} ${a.lastName}`.trim();

function group<T extends { abstractId: string }>(list: T[]) {
  const map = new Map<string, T[]>();
  for (const item of list) map.set(item.abstractId, [...(map.get(item.abstractId) ?? []), item]);
  return map;
}

// What a chair does to many abstracts at once. Each abstract is held to the same rules as a single one
// (assignReviewer, setDecision); one that is refused is skipped with the reason and the rest carry on.
export function createChairTools(db: DB) {
  return {
    // Every submitted abstract of a meeting with its people and decision, for the chair's spreadsheet.
    async listForExport(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const { rows, ids } = await submittedAbstracts(db, editionId);
      if (rows.length === 0) return [];
      const [authors, affiliations, submitters, categories, decided] = await Promise.all([
        db
          .select()
          .from(schema.author)
          .where(inList(schema.author.abstractId, ids))
          .orderBy(schema.author.ordinal),
        db
          .select()
          .from(schema.affiliation)
          .where(inList(schema.affiliation.abstractId, ids))
          .orderBy(schema.affiliation.ordinal),
        db
          .select({ id: schema.user.id, email: schema.user.email })
          .from(schema.user)
          .where(
            inList(
              schema.user.id,
              rows.map((r) => r.submitterId),
            ),
          ),
        db
          .select({ id: schema.abstractCategory.id, name: schema.abstractCategory.name })
          .from(schema.abstractCategory)
          .where(eq(schema.abstractCategory.editionId, editionId)),
        db
          .select({ abstractId: schema.decision.abstractId, outcome: schema.decision.outcome })
          .from(schema.decision)
          .where(inList(schema.decision.abstractId, ids)),
      ]);
      const authorsBy = group(authors);
      const affiliationsBy = group(affiliations);
      const email = new Map(submitters.map((s) => [s.id, s.email]));
      const topic = new Map(categories.map((c) => [c.id, c.name]));
      const outcome = new Map(decided.map((d) => [d.abstractId, d.outcome]));
      // A chair's own abstract: its staged decision is not theirs to read, only a released one, as for its author.
      const own = await ownAbstractIds(db, actor, ids);
      const released = new Set(
        own.size === 0
          ? []
          : (
              await db
                .select({ id: schema.decisionRelease.abstractId })
                .from(schema.decisionRelease)
                .where(inList(schema.decisionRelease.abstractId, [...own]))
            ).map((r) => r.id),
      );
      return rows.map((r) => {
        const people = authorsBy.get(r.id) ?? [];
        return {
          code: r.code,
          title: r.title,
          status: r.status,
          level: r.level,
          topic: r.categoryId ? (topic.get(r.categoryId) ?? null) : null,
          requestedFormat: r.presentationPreference,
          decidedFormat: r.format,
          presenting: people.filter((a) => a.isPresenting).map(personName),
          authors: people.map(personName),
          affiliations: (affiliationsBy.get(r.id) ?? []).map((a) =>
            [a.department, a.institution, a.city, a.region, a.country].filter(Boolean).join(", "),
          ),
          submitterEmail: email.get(r.submitterId) ?? null,
          outcome: own.has(r.id) && !released.has(r.id) ? null : (outcome.get(r.id) ?? null),
        };
      });
    },

    // One reviewer to many abstracts. Conflicts of interest and every other assignReviewer rule still block. The
    // rules are checked from a handful of set-based reads and the assignments are written in batches, so a meeting
    // of thousands is a few dozen D1 calls, not several per abstract (a Worker request has a subrequest limit).
    async assignMany(
      actor: Actor,
      input: { editionId: string; abstractIds: string[]; reviewerId: string },
    ) {
      if (!isChair(actor, input.editionId)) throw new ForbiddenError();
      const ids = [...new Set(input.abstractIds)];
      const skipped: { abstractId: string; reason: string }[] = [];
      if (ids.length === 0) return { assigned: 0, skipped };

      const [reviewer, grant, found, existing, tied, declared, own] = await Promise.all([
        db.query.user.findFirst({ where: eq(schema.user.id, input.reviewerId) }),
        db.query.roleGrant.findFirst({
          columns: { id: true },
          where: and(
            eq(schema.roleGrant.userId, input.reviewerId),
            eq(schema.roleGrant.editionId, input.editionId),
            eq(schema.roleGrant.role, "reviewer"),
            eq(schema.roleGrant.status, "active"),
          ),
        }),
        db
          .select({ id: schema.abstract.id, status: schema.abstract.status })
          .from(schema.abstract)
          .where(
            and(inList(schema.abstract.id, ids), eq(schema.abstract.editionId, input.editionId)),
          ),
        db
          .select({ abstractId: schema.reviewAssignment.abstractId })
          .from(schema.reviewAssignment)
          .where(
            and(
              inList(schema.reviewAssignment.abstractId, ids),
              eq(schema.reviewAssignment.reviewerId, input.reviewerId),
            ),
          ),
        abstractsTiedTo(db, input.reviewerId, ids),
        db
          .select({
            abstractId: schema.reviewConflict.abstractId,
            reason: schema.reviewConflict.reason,
          })
          .from(schema.reviewConflict)
          .where(
            and(
              inList(schema.reviewConflict.abstractId, ids),
              eq(schema.reviewConflict.reviewerId, input.reviewerId),
            ),
          ),
        ownAbstractIds(db, actor, ids),
      ]);
      const abstractById = new Map(found.map((a) => [a.id, a]));
      const already = new Set(existing.map((a) => a.abstractId));
      const declaredBy = new Map(declared.map((d) => [d.abstractId, d.reason]));

      const toAssign: string[] = [];
      for (const abstractId of ids) {
        const abs = abstractById.get(abstractId);
        // Not in this meeting comes first: what another meeting holds is not this chair's to learn.
        if (!abs) {
          skipped.push({ abstractId, reason: new NotFoundError().message });
        } else if (already.has(abstractId)) {
          skipped.push({ abstractId, reason: "Already assigned to this reviewer." });
        } else if (abs.status === "withdrawn" || abs.status === "draft") {
          skipped.push({
            abstractId,
            reason:
              abs.status === "withdrawn"
                ? "The author withdrew this abstract."
                : "This abstract has not been submitted.",
          });
        } else if (own.has(abstractId)) {
          skipped.push({
            abstractId,
            reason:
              "This is your own abstract or your student's. Another chair or an admin has to assign reviewers to it.",
          });
        } else if (!reviewer) {
          skipped.push({ abstractId, reason: new NotFoundError("reviewer not found").message });
        } else if (tied.has(abstractId) || declaredBy.has(abstractId)) {
          const why = tied.has(abstractId) ? TIED_REVIEWER : declaredBy.get(abstractId);
          skipped.push({ abstractId, reason: `Conflict of interest: ${why}.` });
        } else if (!grant) {
          skipped.push({ abstractId, reason: "That person is not a reviewer for this meeting." });
        } else {
          toAssign.push(abstractId);
        }
      }

      // Counted from what was written: a pair another chair assigned in the same moment is not this click's.
      const assigned = await assignReviews(
        db,
        actor,
        input.editionId,
        toAssign.map((abstractId) => ({ abstractId, reviewerId: input.reviewerId })),
      );
      return { assigned, skipped };
    },

    // Accept many undecided abstracts as oral or poster. One that already has a decision is left alone. Staged
    // in set-based reads and batched inserts, like assignMany.
    async acceptMany(
      actor: Actor,
      input: { editionId: string; abstractIds: string[]; presentationType: PresentationType },
    ) {
      if (!isChair(actor, input.editionId)) throw new ForbiddenError();
      if (input.presentationType !== "oral" && input.presentationType !== "poster") {
        throw new ValidationError("Choose oral or poster for an accepted abstract.");
      }
      const ids = [...new Set(input.abstractIds)];
      const skipped: { abstractId: string; reason: string }[] = [];
      if (ids.length === 0) return { decided: 0, skipped };

      const [decided, inEdition, own] = await Promise.all([
        db
          .select({ abstractId: schema.decision.abstractId })
          .from(schema.decision)
          .where(inList(schema.decision.abstractId, ids)),
        db
          .select({ id: schema.abstract.id, status: schema.abstract.status })
          .from(schema.abstract)
          .where(
            and(inList(schema.abstract.id, ids), eq(schema.abstract.editionId, input.editionId)),
          ),
        ownAbstractIds(db, actor, ids),
      ]);
      const decidedIds = new Set(decided.map((d) => d.abstractId));
      const statusOf = new Map(inEdition.map((a) => [a.id, a.status]));

      const toDecide: string[] = [];
      for (const abstractId of ids) {
        const status = statusOf.get(abstractId);
        if (status === undefined) {
          skipped.push({ abstractId, reason: "Not found." });
        } else if (own.has(abstractId)) {
          skipped.push({
            abstractId,
            reason:
              "This is your own abstract or your student's. Another chair or an admin has to decide it.",
          });
        } else if (decidedIds.has(abstractId)) {
          skipped.push({ abstractId, reason: "Already has a decision." });
        } else if (status === "draft" || status === "withdrawn") {
          skipped.push({ abstractId, reason: "Only a submitted abstract can be decided." });
        } else {
          toDecide.push(abstractId);
        }
      }

      const decidedAt = new Date();
      const inserts = chunked(toDecide, rowsPerInsert(12)).map((part) =>
        db
          .insert(schema.decision)
          .values(
            part.map((abstractId) => ({
              editionId: input.editionId,
              abstractId,
              outcome: "accept" as const,
              presentationType: input.presentationType,
              decidedById: actor.userId,
              decidedAt,
            })),
          )
          .onConflictDoNothing({ target: schema.decision.abstractId })
          .returning({ abstractId: schema.decision.abstractId }),
      );
      // Counted from what was written: one another chair decided in the same moment is not this click's.
      return { decided: await rowsWritten(db, inserts), skipped };
    },
  };
}

/** Writes review assignments already checked; a submitted abstract that gets one is under review. */
export async function assignReviews(
  db: DB,
  actor: Actor,
  editionId: string,
  pairs: { abstractId: string; reviewerId: string }[],
) {
  const inserts = chunked(pairs, rowsPerInsert(10)).map((part) =>
    db
      .insert(schema.reviewAssignment)
      .values(part.map((pair) => ({ editionId, ...pair, assignedById: actor.userId })))
      // Another chair assigned the same pair meanwhile: theirs stands.
      .onConflictDoNothing()
      .returning({ id: schema.reviewAssignment.id }),
  );
  const ids = [...new Set(pairs.map((pair) => pair.abstractId))];
  const moves = chunked(ids, 90).map((part) =>
    db
      .update(schema.abstract)
      .set({ status: "under_review" })
      .where(and(inList(schema.abstract.id, part), eq(schema.abstract.status, "submitted"))),
  );
  return rowsWritten(db, [...inserts, ...moves]);
}

// The statements go to D1 in batches of at most 50: one call each, run as a transaction, so a large set is a few
// calls and each call stays small. Returns how many rows the statements that return their rows wrote.
async function rowsWritten(db: DB, statements: BatchItem<"sqlite">[]) {
  let written = 0;
  for (const part of chunked(statements, 50)) {
    const [first, ...rest] = part;
    for (const rows of await db.batch([first, ...rest])) {
      if (Array.isArray(rows)) written += rows.length;
    }
  }
  return written;
}
