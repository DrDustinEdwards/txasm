import { and, eq, isNull, ne, notInArray, sql } from "drizzle-orm";
import { logEvent } from "@dustinedwards/site-runtime/log";
import * as schema from "../../db/schema";
import type { DecisionOutcome, PresentationType } from "../vocab";
import { notTold, SENDING_MS } from "../decision-words";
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
    // status (accept -> accepted, with abstract.format set from the decision, reject -> rejected, revise -> revise, which
    // lets the author edit and resubmit) in the same batch as its release row, then each author is notified through the
    // injected send. A failed send leaves that decision released and not notified, and the next release sends it again.
    async releaseDecisions(actor: Actor, editionId: string, send: SendDecision, shown?: number) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const staged = await db
        .select({
          abstractId: schema.decision.abstractId,
          outcome: schema.decision.outcome,
          decidedAt: schema.decision.decidedAt,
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
      // The page named a number of decisions; one staged since would go out unread.
      if (
        shown !== undefined &&
        staged.filter((r) => r.abstractStatus !== "draft").length !== shown
      ) {
        throw new ValidationError(
          "The decisions have changed since this page opened. Reload the page, then release.",
        );
      }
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
            notifyState: schema.decision.notifyState,
            notifiedAt: schema.decision.notifiedAt,
          })
          .from(schema.decision)
          .innerJoin(
            schema.decisionRelease,
            eq(schema.decisionRelease.abstractId, schema.decision.abstractId),
          )
          .innerJoin(schema.abstract, eq(schema.abstract.id, schema.decision.abstractId))
          .where(
            and(
              eq(schema.decision.editionId, editionId),
              ne(schema.decision.notifyState, "emailed"),
            ),
          )
      ).filter(
        (r) => notTold(r) && r.abstractStatus !== "draft" && r.abstractStatus !== "withdrawn",
      );
      // A chair's own abstract is mailed by another chair or an admin, never by its author.
      const ownMailed = await ownAbstractIds(
        db,
        actor,
        unmailedAll.map((r) => r.abstractId),
      );
      const unmailed = unmailedAll.filter((r) => !ownMailed.has(r.abstractId));
      if (open.length === 0 && unmailed.length === 0)
        return { released: 0, told: 0, unreleased: 0, failed: 0, changed: 0, held };

      // One abstract at a time: its release and its status change together, then its author is told. A failure on one
      // leaves the others to go on, and leaves no author released and unmailed without a later run mailing them.
      let released = 0;
      let told = 0;
      // Not released because of an error, released but not mailed, and changed since the list was read.
      let unreleased = 0;
      let failed = 0;
      let changed = 0;
      let firstError: string | undefined;
      // The refusals this flow expects (no address on file, a mail refusal, a row gone) are warnings; anything else
      // (a D1 fault, a thrown mailer) is an error line. Neither carries the author's address or name.
      const fail = (step: "release" | "notify", abstractId: string, error: unknown) => {
        if (step === "release") unreleased += 1;
        else failed += 1;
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
      const tell = async (abstractId: string) => {
        try {
          if (await mailDecision(db, actor, abstractId, send, true)) told += 1;
        } catch (error) {
          fail("notify", abstractId, error);
        }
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
          // The decision is released as it was read: one changed or cleared since, or an abstract withdrawn since, is
          // left alone by both statements. They land together.
          const stands = and(
            eq(schema.abstract.id, r.abstractId),
            notInArray(schema.abstract.status, ["withdrawn", "draft"]),
            sql`EXISTS (SELECT 1 FROM decision WHERE abstract_id = ${r.abstractId} AND outcome = ${r.outcome} AND presentation_type IS ${r.presentationType} AND decided_at = ${r.decidedAt.getTime()})`,
          );
          const [wrote] = await db.batch([
            db
              .insert(schema.decisionRelease)
              .select(
                db
                  .select({
                    abstractId: schema.abstract.id,
                    editionId: sql<string>`${editionId}`.as("edition_id"),
                    releasedById: sql<string>`${actor.userId}`.as("released_by_id"),
                    releasedAt: sql<number>`${Date.now()}`.as("released_at"),
                  })
                  .from(schema.abstract)
                  .where(stands),
              )
              .onConflictDoNothing()
              .returning({ abstractId: schema.decisionRelease.abstractId }),
            // An accept also records the decided placement on the abstract: judging, the public format filter
            // and the chair export read abstract.format.
            db
              .update(schema.abstract)
              .set(r.outcome === "accept" ? { status, format: r.presentationType } : { status })
              .where(stands),
          ]);
          if (wrote.length === 0) {
            // Another chair's release may have written it, and mails it; anything else changed since it was read.
            if (!(await isReleased(db, r.abstractId))) changed += 1;
            continue;
          }
          released += 1;
        } catch (error) {
          fail("release", r.abstractId, error);
          continue;
        }
        await tell(r.abstractId);
      }
      for (const r of unmailed) await tell(r.abstractId);
      return { released, told, unreleased, failed, changed, held, firstError };
    },

    // Chair/admin mails a released decision to its author, again if it was mailed before.
    /** From a meeting's page the meeting is named: another meeting's abstract is not found, so its mail is never logged here. */
    async notifyAuthor(actor: Actor, abstractId: string, send: SendDecision, editionId?: string) {
      const told = await mailDecision(db, actor, abstractId, send, false, editionId);
      if (!told) throw new ValidationError("The author is being notified now. Reload the page.");
      return told;
    },
  };
}

// Tells an abstract's author the decision. The email is sent through the injected send function, so the email helper
// stays out of the data layer; here we load what the message needs and record the result. The decision is claimed before
// the send, so two people sending at once mail the author once: the claim is in_app, which is already true of a released
// decision (the author reads it on My Abstracts), and a real send makes it emailed with notifiedAt. A failed send puts
// back what was there. Null when someone else has the claim, or, for `firstOnly`, when the author was already told.
async function mailDecision(
  db: DB,
  actor: Actor,
  abstractId: string,
  send: SendDecision,
  firstOnly: boolean,
  editionId?: string,
): Promise<{ notifyState: "emailed" | "in_app"; sent: boolean } | null> {
  const abs = await db.query.abstract.findFirst({
    where: eq(schema.abstract.id, abstractId),
  });
  if (!abs || (editionId !== undefined && abs.editionId !== editionId)) throw new NotFoundError();
  if (!isChair(actor, abs.editionId)) throw new ForbiddenError();
  if (!(await chairsAbstract(db, actor, abs))) {
    throw new ValidationError(
      "This is your own abstract or your student's. Another chair or an admin has to notify its author.",
    );
  }
  if (abs.status === "withdrawn") {
    throw new ValidationError(
      "The author withdrew this abstract, so there is no decision to send.",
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
  const { notifyState, notifiedAt } = decisionRow;
  if (firstOnly && !notTold(decisionRow)) return null;
  // A claim with a time on it is a send still going, or, once it is old, one that stopped part way.
  if (notifyState === "in_app" && notifiedAt && Date.now() - notifiedAt.getTime() < SENDING_MS) {
    return null;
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

  const claimedAt = new Date();
  const claimed = await db
    .update(schema.decision)
    .set({ notifyState: "in_app", notifiedAt: claimedAt })
    .where(
      and(
        eq(schema.decision.id, decisionRow.id),
        eq(schema.decision.notifyState, notifyState),
        notifiedAt
          ? eq(schema.decision.notifiedAt, notifiedAt)
          : isNull(schema.decision.notifiedAt),
        sql`EXISTS (SELECT 1 FROM decision_release WHERE abstract_id = ${abstractId})`,
      ),
    )
    .returning({ id: schema.decision.id });
  if (claimed.length === 0) return null;
  // Only over this send's own claim: a decision changed, or claimed again, since then keeps what it says.
  const record = (state: Partial<typeof schema.decision.$inferInsert>) =>
    db
      .update(schema.decision)
      .set(state)
      .where(
        and(
          eq(schema.decision.id, decisionRow.id),
          eq(schema.decision.notifyState, "in_app"),
          eq(schema.decision.notifiedAt, claimedAt),
        ),
      );

  let result: Awaited<ReturnType<SendDecision>>;
  try {
    result = await send({
      to: submitter.email,
      meetingName: ed?.name ?? "",
      meetingSlug: ed?.slug ?? "",
      title: abs.title,
      outcome: decisionRow.outcome,
      presentationType: decisionRow.presentationType,
      message: decisionRow.decisionMessage,
    });
    // Email that is not set up yet, or a deleted account, leaves the decision in the app. A send that was refused
    // (a bounce, an outage, an unverified sender) is a failure, so the chair can send it again.
    if (!result.sent && !["not_configured", "no_mailbox"].includes(result.code)) {
      throw new ValidationError(
        `The decision email could not be sent (${result.code}). The author is not marked notified; try again.`,
      );
    }
  } catch (error) {
    await record({ notifyState, notifiedAt });
    throw error;
  }
  await record(result.sent ? { notifyState: "emailed" } : { notifiedAt: null });
  return { notifyState: result.sent ? "emailed" : "in_app", sent: result.sent };
}
