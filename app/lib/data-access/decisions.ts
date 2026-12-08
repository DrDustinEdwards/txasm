import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import { logEvent } from "@dustinedwards/site-runtime/log";
import * as schema from "../../db/schema";
import { isEmptyRichText } from "capsomer/behavior/rich-text-field";
import { sanitizeBody } from "../richtext";
import {
  DECISION_OUTCOMES,
  type AbstractStatus,
  type DecisionOutcome,
  type PresentationType,
} from "../vocab";
import { submittedAbstracts } from "./abstracts";
import { ownAbstractIds, refuseOwnAbstract } from "./own-abstract";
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
// The status an abstract returns to when it has no accept or reject: under_review while reviewers are
// assigned, otherwise submitted. An abstract already in one of those stays there.
async function statusWithoutDecision(db: DB, abs: { id: string; status: AbstractStatus }) {
  if (abs.status === "submitted" || abs.status === "under_review") return abs.status;
  const assigned = await db.query.reviewAssignment.findFirst({
    columns: { id: true },
    where: eq(schema.reviewAssignment.abstractId, abs.id),
  });
  return assigned ? ("under_review" as const) : ("submitted" as const);
}

type SendDecision = (payload: {
  to: string;
  meetingName: string;
  title: string;
  outcome: DecisionOutcome;
  presentationType: PresentationType | null;
  message: string | null;
}) => Promise<{ sent: true } | { sent: false; code: string }>;

async function isReleased(db: DB, abstractId: string) {
  return !!(await db.query.decisionRelease.findFirst({
    columns: { abstractId: true },
    where: eq(schema.decisionRelease.abstractId, abstractId),
  }));
}

export function createDecisions(db: DB) {
  return {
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
      await db
        .insert(schema.decision)
        .values({ editionId: abs.editionId, abstractId: input.abstractId, ...fields })
        // The update applies only while the decision is not released: a release between the check above and this write
        // leaves the released decision as it was.
        .onConflictDoUpdate({
          target: schema.decision.abstractId,
          set: fields,
          setWhere: sql`NOT EXISTS (SELECT 1 FROM decision_release WHERE abstract_id = ${input.abstractId})`,
        });

      return this.getForAbstract(actor, input.abstractId);
    },

    async listForEdition(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const { rows, ids, namesByAbstract } = await submittedAbstracts(db, editionId);
      if (rows.length === 0) return [];

      const submittedReviews = await db
        .select({
          abstractId: schema.review.abstractId,
          recommendation: schema.review.recommendation,
        })
        .from(schema.review)
        .where(and(inList(schema.review.abstractId, ids), eq(schema.review.status, "submitted")));
      const decisionRows = await db
        .select({
          decision: schema.decision,
          releasedAt: schema.decisionRelease.releasedAt,
        })
        .from(schema.decision)
        .leftJoin(
          schema.decisionRelease,
          eq(schema.decisionRelease.abstractId, schema.decision.abstractId),
        )
        .where(inList(schema.decision.abstractId, ids));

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
      const own = await ownAbstractIds(db, actor, ids);

      return rows.map((r) => {
        const found = decisionByAbstract.get(r.id);
        const decisionRow = found?.decision;
        const summary = summaryByAbstract.get(r.id) ?? emptySummary();
        return {
          id: r.id,
          title: r.title,
          status: r.status,
          submittedAt: r.submittedAt,
          authorNames: namesByAbstract.get(r.id) ?? [],
          // A chair's own abstract: another chair or an admin decides it.
          own: own.has(r.id),
          reviewCount: summary.total,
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
      if (!isChair(actor, abs.editionId) && abs.submitterId !== actor.userId) {
        throw new ForbiddenError();
      }
      const row = await db.query.decision.findFirst({
        where: eq(schema.decision.abstractId, abstractId),
      });
      if (!row) return null;
      if (!isChair(actor, abs.editionId)) {
        if (!(await isReleased(db, abstractId))) return null;
      }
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

    // Chair/admin removes a decision, staged or released, for corrections. An accepted or rejected
    // abstract, or one sent back for revision, goes back to under_review when reviewers are assigned, otherwise
    // to submitted; any other status stays.
    async clearDecision(actor: Actor, abstractId: string) {
      const abs = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, abstractId),
      });
      if (!abs) throw new NotFoundError();
      if (!isChair(actor, abs.editionId)) throw new ForbiddenError();

      const decided = await db.query.decision.findFirst({
        columns: { presentationType: true },
        where: eq(schema.decision.abstractId, abstractId),
      });
      const clear = db.delete(schema.decision).where(eq(schema.decision.abstractId, abstractId));
      const unrelease = db
        .delete(schema.decisionRelease)
        .where(eq(schema.decisionRelease.abstractId, abstractId));
      if (abs.status === "accepted" || abs.status === "rejected" || abs.status === "revise") {
        await db.batch([
          clear,
          unrelease,
          db
            .update(schema.abstract)
            .set({
              status: await statusWithoutDecision(db, abs),
              // The decided placement goes with the decision. An archived abstract with no decision keeps its format.
              ...(decided?.presentationType ? { format: null } : {}),
            })
            .where(eq(schema.abstract.id, abstractId)),
        ]);
      } else {
        await db.batch([clear, unrelease]);
      }

      return { abstractId };
    },

    // Chair/admin releases every staged decision of a meeting at once. Each decided abstract moves to its
    // status (accept -> accepted, with abstract.format set from the decision, reject -> rejected, revise -> revise, which lets the author edit and resubmit) in the same
    // batch as its release row, then each author is notified through the injected send. A failed send
    // leaves that decision released and not notified (the chair can notify it again).
    async releaseDecisions(actor: Actor, editionId: string, send: SendDecision) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const staged = await db
        .select({
          abstractId: schema.decision.abstractId,
          outcome: schema.decision.outcome,
          presentationType: schema.decision.presentationType,
          abstractStatus: schema.abstract.status,
        })
        .from(schema.decision)
        .innerJoin(schema.abstract, eq(schema.abstract.id, schema.decision.abstractId))
        .leftJoin(
          schema.decisionRelease,
          eq(schema.decisionRelease.abstractId, schema.decision.abstractId),
        )
        .where(
          and(eq(schema.decision.editionId, editionId), isNull(schema.decisionRelease.abstractId)),
        );
      // A chair does not release the decision on their own abstract; it waits for another chair or an admin.
      const own = await ownAbstractIds(
        db,
        actor,
        staged.map((r) => r.abstractId),
      );
      const held = staged.filter((r) => own.has(r.abstractId)).length;
      const open = staged.filter(
        (r) =>
          r.abstractStatus !== "draft" &&
          r.abstractStatus !== "withdrawn" &&
          !own.has(r.abstractId),
      );
      // Released earlier and never mailed (an earlier run stopped part way, or a send failed): they are mailed again now.
      const unmailed = (
        await db
          .select({
            abstractId: schema.decision.abstractId,
            abstractStatus: schema.abstract.status,
          })
          .from(schema.decision)
          .innerJoin(
            schema.decisionRelease,
            eq(schema.decisionRelease.abstractId, schema.decision.abstractId),
          )
          .innerJoin(schema.abstract, eq(schema.abstract.id, schema.decision.abstractId))
          .where(
            and(eq(schema.decision.editionId, editionId), eq(schema.decision.notifyState, "none")),
          )
      ).filter((r) => r.abstractStatus !== "draft" && r.abstractStatus !== "withdrawn");
      if (open.length === 0 && unmailed.length === 0)
        return { released: 0, failed: 0, held, firstError: undefined };

      // One abstract at a time: its release and its status change together, then its author is told. A failure on one
      // leaves the others to go on, and leaves no author released and unmailed without a later run mailing them.
      let released = 0;
      let failed = 0;
      let firstError: string | undefined;
      // The refusals this flow expects (no address on file, a mail refusal, a row gone) are warnings; anything else
      // (a D1 fault, a thrown mailer) is an error line. Neither carries the author's address or name.
      const fail = (step: "release" | "notify", abstractId: string, error: unknown) => {
        failed += 1;
        const expected =
          error instanceof ValidationError ||
          error instanceof NotFoundError ||
          error instanceof ForbiddenError;
        const message = error instanceof Error ? error.message.slice(0, 200) : "unknown error";
        firstError ??= message;
        logEvent(
          "decision_release_failed",
          { step, abstractId, kind: error instanceof Error ? error.name : "unknown", message },
          { level: expected ? "warn" : "error" },
        );
      };
      for (const r of open) {
        const status =
          r.outcome === "accept"
            ? ("accepted" as const)
            : r.outcome === "reject"
              ? ("rejected" as const)
              : ("revise" as const);
        try {
          await db.batch([
            db
              .insert(schema.decisionRelease)
              .values({ abstractId: r.abstractId, editionId, releasedById: actor.userId }),
            // An accept also records the decided placement on the abstract: judging, the public format filter
            // and the chair export read abstract.format.
            db
              .update(schema.abstract)
              .set(r.outcome === "accept" ? { status, format: r.presentationType } : { status })
              // Not an abstract the author withdrew since the list was read.
              .where(
                and(
                  eq(schema.abstract.id, r.abstractId),
                  ne(schema.abstract.status, "withdrawn"),
                  ne(schema.abstract.status, "draft"),
                ),
              ),
          ]);
          released += 1;
        } catch (error) {
          fail("release", r.abstractId, error);
          continue;
        }
        try {
          await this.notifyAuthor(actor, r.abstractId, send);
        } catch (error) {
          fail("notify", r.abstractId, error);
        }
      }
      for (const r of unmailed) {
        try {
          await this.notifyAuthor(actor, r.abstractId, send);
        } catch (error) {
          fail("notify", r.abstractId, error);
        }
      }
      return { released, failed, held, firstError };
    },

    // Notify the abstract's author of the decision. The email is sent by the
    // caller through the injected send function, so the email helper stays out of
    // the data layer; here we load what the message needs and record the result.
    // On a real send the state becomes emailed with notifiedAt; when email is
    // dormant it becomes in_app (the author already sees the decision in the app)
    // and notifiedAt is left unset. Chair/admin only.
    async notifyAuthor(
      actor: Actor,
      abstractId: string,
      send: SendDecision,
    ): Promise<{ notifyState: "emailed" | "in_app"; sent: boolean }> {
      const abs = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, abstractId),
      });
      if (!abs) throw new NotFoundError();
      if (!isChair(actor, abs.editionId)) throw new ForbiddenError();

      const decisionRow = await db.query.decision.findFirst({
        where: eq(schema.decision.abstractId, abstractId),
      });
      if (!decisionRow) {
        throw new ValidationError("Record a decision before notifying the author.");
      }
      if (!(await isReleased(db, abstractId))) {
        throw new ValidationError("Release the decision first.");
      }

      const submitter = await db.query.user.findFirst({
        where: eq(schema.user.id, abs.submitterId),
      });
      if (!submitter?.email) {
        throw new ValidationError("The author has no email address on file.");
      }
      const ed = await db.query.edition.findFirst({
        where: eq(schema.edition.id, abs.editionId),
      });

      const result = await send({
        to: submitter.email,
        meetingName: ed?.name ?? "",
        title: abs.title,
        outcome: decisionRow.outcome,
        presentationType: decisionRow.presentationType,
        message: decisionRow.decisionMessage,
      });

      // Only an email that is not set up yet leaves the author to read the decision in the app. A send that was
      // refused (a bounce, an outage, an unverified sender) is a failure: the state stays as it was, so the chair
      // can send it again, and a release counts it as not notified.
      if (!result.sent && result.code !== "not_configured") {
        throw new ValidationError(
          `The decision email could not be sent (${result.code}). The author is not marked notified; try again.`,
        );
      }
      if (result.sent) {
        await db
          .update(schema.decision)
          .set({ notifyState: "emailed", notifiedAt: new Date() })
          .where(eq(schema.decision.id, decisionRow.id));
        return { notifyState: "emailed", sent: true };
      }
      await db
        .update(schema.decision)
        .set({ notifyState: "in_app" })
        .where(eq(schema.decision.id, decisionRow.id));
      return { notifyState: "in_app", sent: false };
    },
  };
}
