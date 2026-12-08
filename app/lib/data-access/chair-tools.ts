import { and, eq } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import type { PresentationType } from "../vocab";
import { submittedAbstracts } from "./abstracts";
import {
  type Actor,
  ConflictOfInterestError,
  type DB,
  ForbiddenError,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";
import { createDecisions } from "./decisions";
import { createReviews } from "./reviews";

const personName = (a: { firstName: string; lastName: string }) =>
  `${a.firstName} ${a.lastName}`.trim();

function group<T extends { abstractId: string }>(list: T[]) {
  const map = new Map<string, T[]>();
  for (const item of list) map.set(item.abstractId, [...(map.get(item.abstractId) ?? []), item]);
  return map;
}

// What a chair does to many abstracts at once. Each abstract goes through the same rules as a single one
// (assignReviewer, setDecision); one that is refused is skipped with the reason and the rest carry on.
export function createChairTools(db: DB) {
  const reviews = createReviews(db);
  const decisions = createDecisions(db);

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
            [a.department, a.institution, a.city, a.country].filter(Boolean).join(", "),
          ),
          submitterEmail: email.get(r.submitterId) ?? null,
          outcome: outcome.get(r.id) ?? null,
        };
      });
    },

    // One reviewer to many abstracts. Conflicts of interest and every other assignReviewer rule still block.
    async assignMany(
      actor: Actor,
      input: { editionId: string; abstractIds: string[]; reviewerId: string },
    ) {
      if (!isChair(actor, input.editionId)) throw new ForbiddenError();
      const ids = [...new Set(input.abstractIds)];
      const existing = ids.length
        ? await db
            .select({ abstractId: schema.reviewAssignment.abstractId })
            .from(schema.reviewAssignment)
            .where(
              and(
                inList(schema.reviewAssignment.abstractId, ids),
                eq(schema.reviewAssignment.reviewerId, input.reviewerId),
              ),
            )
        : [];
      const already = new Set(existing.map((a) => a.abstractId));
      let assigned = 0;
      const skipped: { abstractId: string; reason: string }[] = [];
      for (const abstractId of ids) {
        if (already.has(abstractId)) {
          skipped.push({ abstractId, reason: "Already assigned to this reviewer." });
          continue;
        }
        try {
          await reviews.assignReviewer(actor, { ...input, abstractId });
          assigned += 1;
        } catch (error) {
          if (error instanceof ConflictOfInterestError) {
            skipped.push({ abstractId, reason: `Conflict of interest: ${error.message}.` });
          } else if (error instanceof ValidationError || error instanceof NotFoundError) {
            skipped.push({ abstractId, reason: error.message });
          } else {
            throw error;
          }
        }
      }
      return { assigned, skipped };
    },

    // Accept many undecided abstracts as oral or poster. One that already has a decision is left alone.
    async acceptMany(
      actor: Actor,
      input: { editionId: string; abstractIds: string[]; presentationType: PresentationType },
    ) {
      if (!isChair(actor, input.editionId)) throw new ForbiddenError();
      const ids = [...new Set(input.abstractIds)];
      const decided = new Set(
        ids.length
          ? (
              await db
                .select({ abstractId: schema.decision.abstractId })
                .from(schema.decision)
                .where(inList(schema.decision.abstractId, ids))
            ).map((d) => d.abstractId)
          : [],
      );
      const inEdition = new Set(
        ids.length
          ? (
              await db
                .select({ id: schema.abstract.id })
                .from(schema.abstract)
                .where(
                  and(
                    inList(schema.abstract.id, ids),
                    eq(schema.abstract.editionId, input.editionId),
                  ),
                )
            ).map((a) => a.id)
          : [],
      );
      let count = 0;
      const skipped: { abstractId: string; reason: string }[] = [];
      for (const abstractId of ids) {
        if (!inEdition.has(abstractId)) {
          skipped.push({ abstractId, reason: "Not found." });
          continue;
        }
        if (decided.has(abstractId)) {
          skipped.push({ abstractId, reason: "Already has a decision." });
          continue;
        }
        try {
          await decisions.setDecision(actor, {
            abstractId,
            outcome: "accept",
            presentationType: input.presentationType,
          });
          count += 1;
        } catch (error) {
          if (!(error instanceof ValidationError)) throw error;
          skipped.push({ abstractId, reason: error.message });
        }
      }
      return { decided: count, skipped };
    },
  };
}
