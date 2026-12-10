import { logEvent } from "@dustinedwards/site-runtime/log";
import { and, desc, eq, exists, inArray } from "drizzle-orm";
import { chunked, inList, rowsPerInsert } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import type { Capture, Checkout, PaymentProviderId } from "../payments/provider";
import { type Actor, type DB, NotFoundError, runBatch, ValidationError } from "./core";
import { membershipWrites } from "./membership";
import { moneyBehind, PROVIDER_METHOD } from "./payment-flags";

export type Payment = typeof schema.payment.$inferSelect;

export const STILL_CONFIRMING =
  "Your earlier payment for this meeting is still being confirmed. This page will show it as paid once it clears. Please do not pay again, so you are not charged twice.";

/** What a checkout is for, worked out here from the payer's unpaid registrations. */
export interface CheckoutQuote {
  paymentId: string;
  amountCents: number;
  currency: string;
  count: number;
}

export type SettleOutcome = "completed" | "already" | "mismatch" | "orphan" | "duplicate";

// A capture can still land on an attempt that was given up on (its webhook, or a capture call already on the way): the
// money moved, so it counts.
const OPEN = ["created", "pending", "failed"] as const;
// How many of a payer's open attempts a new checkout asks the provider about first.
const CHECKED_PER_RUN = 10;

export const covered = (db: DB, paymentId: string) =>
  db
    .select({ id: schema.paymentRegistration.registrationId })
    .from(schema.paymentRegistration)
    .where(eq(schema.paymentRegistration.paymentId, paymentId));

// Brings each covered registration's membership in line with what the payment just did to it. Safe to repeat.
export async function followMemberships(db: DB, paymentId: string) {
  const rows = await db
    .select()
    .from(schema.registration)
    .where(inArray(schema.registration.id, covered(db, paymentId)));
  for (const row of rows) await runBatch(db, await membershipWrites(db, row));
}

// True when a registration this payment covers is active and already paid by something else: another capture, or an
// organizer's own record. A registration paid by this very capture does not count (a retry after the first half ran).
async function paidByAnother(db: DB, paymentId: string, captureId: string) {
  const [other] = await db
    .select({ id: schema.registration.id })
    .from(schema.registration)
    .where(
      and(
        inArray(schema.registration.id, covered(db, paymentId)),
        eq(schema.registration.status, "active"),
        inArray(schema.registration.paymentStatus, ["paid", "refunded", "waived"]),
      ),
    );
  if (!other) return false;
  const [mine] = await db
    .select({ id: schema.registration.id })
    .from(schema.registration)
    .where(
      and(
        inArray(schema.registration.id, covered(db, paymentId)),
        eq(schema.registration.paymentRef, captureId),
      ),
    )
    .limit(1);
  return !mine;
}

// Marks a payment completed and its registrations paid; the second time it changes nothing: the return from the
// provider and its webhook both end here, in either order. A capture that finds every registration it covered already
// paid by something else is a duplicate: the payment is marked so and the admin list shows a refund due.
export async function settle(db: DB, row: Payment, capture: Capture): Promise<SettleOutcome> {
  if (
    row.status === "completed" ||
    row.status === "refunded" ||
    row.status === "duplicate" ||
    row.status === "mismatch"
  ) {
    return "already";
  }
  if (capture.amountCents !== row.amountCents || capture.currency !== row.currency) {
    // The money moved but not for the amount owed. The payment is marked so, with what was taken, and the registrations
    // stay as they were: the organizer's list shows it, and no new checkout starts while it stands.
    await db
      .update(schema.payment)
      .set({
        status: "mismatch",
        providerCaptureId: capture.captureId,
        capturedCents: capture.amountCents,
        completedAt: new Date(),
      })
      .where(and(eq(schema.payment.id, row.id), inArray(schema.payment.status, OPEN)));
    logEvent(
      "payment_mismatch",
      {
        payment: row.id,
        provider: row.provider,
        owedCents: row.amountCents,
        takenCents: capture.amountCents,
        currency: capture.currency,
      },
      { level: "error" },
    );
    return "mismatch";
  }
  const now = new Date();
  const open = and(eq(schema.payment.id, row.id), inArray(schema.payment.status, OPEN));
  // The registrations first: how many this capture marks paid says whether the money was owed. Their memberships go in
  // the same batch, so a stop between the two leaves no paid registration without its membership.
  const coming = await db
    .select()
    .from(schema.registration)
    .where(
      and(
        inArray(schema.registration.id, covered(db, row.id)),
        eq(schema.registration.paymentStatus, "unpaid"),
        eq(schema.registration.status, "active"),
      ),
    );
  const memberships = (
    await Promise.all(
      coming.map((reg) => membershipWrites(db, { ...reg, paymentStatus: "paid" as const })),
    )
  ).flat();
  const [paid] = await db.batch([
    db
      .update(schema.registration)
      .set({
        paymentStatus: "paid",
        paymentMethod: PROVIDER_METHOD[row.provider],
        paymentRef: capture.captureId,
        paidAt: now,
      })
      .where(
        and(
          inArray(schema.registration.id, covered(db, row.id)),
          eq(schema.registration.paymentStatus, "unpaid"),
          // A registration canceled since the payment began is not marked paid; see the orphan check below.
          eq(schema.registration.status, "active"),
          exists(db.select({ id: schema.payment.id }).from(schema.payment).where(open)),
        ),
      )
      .returning({ id: schema.registration.id }),
    ...memberships,
  ]);
  if (paid.length === 0 && (await paidByAnother(db, row.id, capture.captureId))) {
    // Another attempt (or an organizer) already paid what this one covered: the money moved twice.
    const [marked] = await db
      .update(schema.payment)
      .set({ status: "duplicate", providerCaptureId: capture.captureId, completedAt: now })
      .where(open)
      .returning({ id: schema.payment.id });
    if (!marked) return "already";
    logEvent("payment_duplicate", { payment: row.id, provider: row.provider }, { level: "error" });
    return "duplicate";
  }
  const done = await db
    .update(schema.payment)
    .set({ status: "completed", providerCaptureId: capture.captureId, completedAt: now })
    .where(open)
    .returning({ id: schema.payment.id });
  // Idempotent: brings every covered registration's membership in line with what is now recorded.
  await followMemberships(db, row.id);
  if (done.length === 0) return "already";
  // The money moved but a registration it covered is no longer active: the payment stays completed, and the admin
  // list shows the registration as paid and canceled, so an organizer refunds it.
  const [orphan] = await db
    .select({ id: schema.registration.id })
    .from(schema.registration)
    .where(
      and(
        inArray(schema.registration.id, covered(db, row.id)),
        eq(schema.registration.status, "canceled"),
      ),
    )
    .limit(1);
  if (orphan) {
    logEvent("payment_orphan", { payment: row.id, provider: row.provider }, { level: "error" });
    return "orphan";
  }
  return "completed";
}

// True while every registration the attempt covers is still active and unpaid, for the amount the attempt is for.
export async function stillOwed(db: DB, row: Payment) {
  const owed = await db
    .select({ totalCents: schema.registration.totalCents })
    .from(schema.registration)
    .where(
      and(
        inArray(schema.registration.id, covered(db, row.id)),
        eq(schema.registration.status, "active"),
        eq(schema.registration.paymentStatus, "unpaid"),
      ),
    );
  const lines = await covered(db, row.id);
  const total = owed.reduce((sum, line) => sum + line.totalCents, 0);
  return owed.length === lines.length && total === row.amountCents;
}

// Closes attempts nothing was taken for yet: the payer backed out, changed what they owe, or never approved. A
// `pending` attempt may already hold the payer's money, so it is never closed here, only by the provider's own word.
export const giveUp = (db: DB, where: ReturnType<typeof and>) =>
  db
    .update(schema.payment)
    .set({ status: "failed" })
    .where(and(where, eq(schema.payment.status, "created")));

// The provider says the attempt took nothing and never will (refused, denied, voided, expired).
export const endAttempt = (db: DB, where: ReturnType<typeof and>) =>
  db
    .update(schema.payment)
    .set({ status: "failed" })
    .where(and(where, inArray(schema.payment.status, ["created", "pending"])));

/** A signed-in person paying for the registrations they made. Every method is the payer's own. */
export function createPayments(db: DB) {
  const mine = async (actor: Actor, paymentId: string) => {
    const row = await db.query.payment.findFirst({ where: eq(schema.payment.id, paymentId) });
    if (!row || row.payerId !== actor.userId) throw new NotFoundError();
    return row;
  };

  // The active registrations the actor made for a meeting and has not paid.
  const unpaid = (actor: Actor, editionId: string) =>
    db
      .select({
        id: schema.registration.id,
        totalCents: schema.registration.totalCents,
        currency: schema.registration.currency,
      })
      .from(schema.registration)
      .where(
        and(
          eq(schema.registration.editionId, editionId),
          eq(schema.registration.registeredById, actor.userId),
          eq(schema.registration.status, "active"),
          eq(schema.registration.paymentStatus, "unpaid"),
        ),
      );

  return {
    /**
     * Starts a checkout for every unpaid registration the actor made for a meeting. The amount is summed here and
     * handed to `open`, which asks the provider for a checkout of exactly that; nothing about it comes from the form.
     * An earlier attempt that was never finished is closed, so two attempts can never both be captured.
     */
    async start(
      actor: Actor,
      editionId: string,
      open: (quote: CheckoutQuote) => Promise<Checkout & { provider: PaymentProviderId }>,
    ) {
      const rows = await unpaid(actor, editionId);
      const due = rows.filter((row) => row.totalCents > 0);
      if (due.length === 0) throw new ValidationError("There is nothing to pay.");
      const currency = due[0].currency;
      if (due.some((row) => row.currency !== currency)) {
        throw new ValidationError("These registrations cannot be paid together. Ask an organizer.");
      }
      // Money already taken for one of them: a payment completed (or was taken for another amount) and the registration
      // does not show it, as when it was canceled and brought back. Paying again would charge twice.
      if (
        (
          await moneyBehind(
            db,
            due.map((row) => row.id),
          )
        ).size > 0
      ) {
        throw new ValidationError(
          "A payment for one of these registrations was already received. Ask an organizer to check it, so you are not charged twice.",
        );
      }
      // An earlier attempt whose capture is not settled may have taken the money already. The caller asks the provider
      // about every open attempt before it comes here (checkout.server.ts), so one still pending is pending there too.
      const [waiting] = await db
        .select({ id: schema.payment.id })
        .from(schema.payment)
        .where(
          and(
            eq(schema.payment.payerId, actor.userId),
            eq(schema.payment.status, "pending"),
            inArray(
              schema.payment.id,
              db
                .select({ id: schema.paymentRegistration.paymentId })
                .from(schema.paymentRegistration)
                .where(
                  inList(
                    schema.paymentRegistration.registrationId,
                    due.map((row) => row.id),
                  ),
                ),
            ),
          ),
        )
        .limit(1);
      if (waiting) throw new ValidationError(STILL_CONFIRMING);
      const id = crypto.randomUUID();
      const amountCents = due.reduce((sum, row) => sum + row.totalCents, 0);
      const opened = await open({ paymentId: id, amountCents, currency, count: due.length });

      const lines = due.map((row) => ({
        paymentId: id,
        registrationId: row.id,
        amountCents: row.totalCents,
      }));
      await runBatch(db, [
        giveUp(
          db,
          and(eq(schema.payment.payerId, actor.userId), eq(schema.payment.editionId, editionId)),
        ),
        db.insert(schema.payment).values({
          id,
          editionId,
          payerId: actor.userId,
          provider: opened.provider,
          providerOrderId: opened.orderId,
          amountCents,
          currency,
        }),
        // D1 takes 100 bound values a statement.
        ...chunked(lines, rowsPerInsert(3)).map((part) =>
          db.insert(schema.paymentRegistration).values(part),
        ),
      ]);
      return { id, amountCents, currency, approveUrl: opened.approveUrl };
    },

    /**
     * Read before taking the money. "ready" only while the attempt is open and still matches what is owed: a
     * registration canceled, paid by hand or added to a newer attempt since makes it "stale", and it is closed.
     */
    async forCapture(actor: Actor, paymentId: string) {
      const row = await mine(actor, paymentId);
      if (row.status === "completed" || row.status === "refunded" || row.status === "duplicate") {
        return { payment: row, state: "done" as const };
      }
      if (row.status === "mismatch") return { payment: row, state: "review" as const };
      if (row.status === "failed") return { payment: row, state: "stale" as const };
      if (!(await stillOwed(db, row))) {
        // A capture already tried may have taken the money: the provider is asked (checkout.server.ts), not the payer.
        if (row.status === "pending") return { payment: row, state: "waiting" as const };
        await giveUp(db, eq(schema.payment.id, row.id));
        return { payment: row, state: "stale" as const };
      }
      return { payment: row, state: "ready" as const };
    },

    /**
     * The actor's attempts for a meeting that have not ended, for the check a new checkout makes first. `current`
     * marks one that is for exactly what the actor owes now, so the payer can go back to it instead of a new one.
     */
    async openFor(actor: Actor, editionId: string) {
      const rows = await db
        .select()
        .from(schema.payment)
        .where(
          and(
            eq(schema.payment.payerId, actor.userId),
            eq(schema.payment.editionId, editionId),
            inArray(schema.payment.status, ["created", "pending"]),
          ),
        )
        .orderBy(desc(schema.payment.createdAt))
        .limit(CHECKED_PER_RUN);
      if (rows.length === 0) return [];
      const due = (await unpaid(actor, editionId)).filter((row) => row.totalCents > 0);
      const owed = new Map(due.map((row) => [row.id, row.totalCents]));
      return Promise.all(
        rows.map(async (row) => {
          const lines = await db
            .select()
            .from(schema.paymentRegistration)
            .where(eq(schema.paymentRegistration.paymentId, row.id));
          const current =
            lines.length === owed.size &&
            lines.every((line) => owed.get(line.registrationId) === line.amountCents);
          return { ...row, current };
        }),
      );
    },

    async complete(actor: Actor, paymentId: string, capture: Capture) {
      return settle(db, await mine(actor, paymentId), capture);
    },

    /** A capture was tried and its answer is not known: the money may have moved, so no second checkout starts yet. */
    async markPending(actor: Actor, paymentId: string) {
      const row = await mine(actor, paymentId);
      await db
        .update(schema.payment)
        .set({ status: "pending" })
        // Also an attempt closed while its capture was on the way: the scheduled check then asks about it.
        .where(and(eq(schema.payment.id, row.id), inArray(schema.payment.status, OPEN)));
    },

    /** The payer backed out before anything was taken. A pending attempt stays: its money may have moved. */
    async markFailed(actor: Actor, paymentId: string) {
      const row = await mine(actor, paymentId);
      await giveUp(db, eq(schema.payment.id, row.id));
    },

    /** The provider refused the capture: nothing was taken. Never undoes a completed payment. */
    async markRefused(actor: Actor, paymentId: string) {
      const row = await mine(actor, paymentId);
      await endAttempt(db, eq(schema.payment.id, row.id));
    },
  };
}
