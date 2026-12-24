import { and, eq, isNull, ne, notInArray, sql } from "drizzle-orm";
import { logEvent } from "@dustinedwards/site-runtime/log";
import * as schema from "../../db/schema";
import type { DecisionOutcome, PresentationType } from "../vocab";
import { assertResultStands } from "./abstract-rules";
import { chairsAbstract, ownAbstractIds } from "./own-abstract";
import {
  type Actor,
  type DB,
  ForbiddenError,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";

export type SendDecision = (payload: {
  to: string;
  meetingName: string;
  meetingSlug: string;
  title: string;
  outcome: DecisionOutcome;
  presentationType: PresentationType | null;
  message: string | null;
}) => Promise<{ sent: true } | { sent: false; code: string }>;

export async function isReleased(db: DB, abstractId: string) {
  return !!(await db.query.decisionRelease.findFirst({
    columns: { abstractId: true },
    where: eq(schema.decisionRelease.abstractId, abstractId),
  }));
}

// Releasing the staged decisions of a meeting and telling each author. Split from decisions.ts, and spread into the
// same `decisions` area by createDecisions.
export function createDecisionRelease(db: DB) {
  return {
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
          format: schema.abstract.format,
          inCompetition: schema.abstract.inCompetition,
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
      const unmailedAll = (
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
      // A chair's own abstract is mailed by another chair or an admin, never by its author.
      const ownMailed = await ownAbstractIds(
        db,
        actor,
        unmailedAll.map((r) => r.abstractId),
      );
      const unmailed = unmailedAll.filter((r) => !ownMailed.has(r.abstractId));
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
          if (r.outcome !== "accept" || r.presentationType !== r.format) {
            await assertResultStands(db, {
              id: r.abstractId,
              status: r.abstractStatus,
              inCompetition: r.inCompetition,
            });
          }
          await db.batch([
            // The release row is written only for an abstract that is still not withdrawn or a draft, in the same
            // statement that reads it, so a withdrawal since the list was read gets no release and no mail.
            db.insert(schema.decisionRelease).select(
              db
                .select({
                  abstractId: schema.abstract.id,
                  editionId: sql<string>`${editionId}`.as("edition_id"),
                  releasedById: sql<string>`${actor.userId}`.as("released_by_id"),
                  releasedAt: sql<number>`${Date.now()}`.as("released_at"),
                })
                .from(schema.abstract)
                .where(
                  and(
                    eq(schema.abstract.id, r.abstractId),
                    notInArray(schema.abstract.status, ["withdrawn", "draft"]),
                  ),
                ),
            ),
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
          // Nothing was written for an abstract withdrawn since the list was read: it is not released or mailed.
          if (!(await isReleased(db, r.abstractId))) continue;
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
      if (!(await chairsAbstract(db, actor, abs))) {
        throw new ValidationError(
          "This is your own abstract or your student's. Another chair or an admin has to notify its author.",
        );
      }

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
        meetingSlug: ed?.slug ?? "",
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
