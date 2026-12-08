import { logEvent } from "@dustinedwards/site-runtime/log";
import { and, eq, exists, gt, inArray } from "drizzle-orm";
import { chunked, inList, rowsPerInsert } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import type { Capture, Checkout, PaymentProviderId } from "../payments/provider";
import { type Actor, type DB, NotFoundError, runBatch, ValidationError } from "./core";
import { membershipWrites } from "./membership";
import { moneyBehind, PROVIDER_METHOD } from "./payment-flags";

type Payment = typeof schema.payment.$inferSelect;

/** What a checkout is for, worked out here from the payer's unpaid registrations. */
export interface CheckoutQuote {
  paymentId: string;
  amountCents: number;
  currency: string;
  count: number;
}

export type SettleOutcome = "completed" | "already" | "mismatch" | "orphan" | "duplicate";

// A capture can still land on an attempt that was given up on: the money moved, so it counts.
const OPEN = ["created", "pending", "failed"] as const;
// A capture whose answer was lost blocks a second checkout for this long; after that the payer may try again, and a
// capture that then lands on registrations already paid is caught as a duplicate.
const PENDING_BLOCKS_MS = 60 * 60 * 1000;

const covered = (db: DB, paymentId: string) =>
  db
    .select({ id: schema.paymentRegistration.registrationId })
    .from(schema.paymentRegistration)
    .where(eq(schema.paymentRegistration.paymentId, paymentId));

// Brings each covered registration's membership in line with what the payment just did to it. Safe to repeat.
async function followMemberships(db: DB, paymentId: string) {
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
async function settle(db: DB, row: Payment, capture: Capture): Promise<SettleOutcome> {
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

const giveUp = (db: DB, where: ReturnType<typeof and>) =>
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
      const rows = await db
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
      // An earlier attempt whose capture was tried and not answered may have taken the money already. Wait for it:
      // the webhook or the payer's return settles it, and a second checkout now could charge them twice.
      const [waiting] = await db
        .select({ id: schema.payment.id })
        .from(schema.payment)
        .where(
          and(
            eq(schema.payment.payerId, actor.userId),
            eq(schema.payment.status, "pending"),
            gt(schema.payment.updatedAt, new Date(Date.now() - PENDING_BLOCKS_MS)),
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
      if (waiting) {
        throw new ValidationError(
          "Your earlier payment for this meeting is still being confirmed. Wait a few minutes and check this page before paying again, so you are not charged twice.",
        );
      }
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
      if (owed.length !== lines.length || total !== row.amountCents) {
        await giveUp(db, eq(schema.payment.id, row.id));
        return { payment: row, state: "stale" as const };
      }
      return { payment: row, state: "ready" as const };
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
        .where(
          and(
            eq(schema.payment.id, row.id),
            inArray(schema.payment.status, ["created", "pending"]),
          ),
        );
    },

    /** The payer backed out, or the provider refused. Never undoes a completed payment. */
    async markFailed(actor: Actor, paymentId: string) {
      const row = await mine(actor, paymentId);
      await giveUp(db, eq(schema.payment.id, row.id));
    },
  };
}

/**
 * The provider's webhook: a machine caller with no acting user, let in by the provider's signature on the delivery
 * (app/lib/payments). It finds a payment only by the ids the provider issued for it.
 */
export function createPaymentEvents(db: DB) {
  const byOrder = (provider: PaymentProviderId, orderId: string) =>
    db.query.payment.findFirst({
      where: and(
        eq(schema.payment.provider, provider),
        eq(schema.payment.providerOrderId, orderId),
      ),
    });

  return {
    async completed(provider: PaymentProviderId, orderId: string, capture: Capture) {
      const row = await byOrder(provider, orderId);
      if (!row) return { outcome: "unknown" as const, paymentId: "" };
      return { outcome: await settle(db, row, capture), paymentId: row.id };
    },

    async failed(provider: PaymentProviderId, orderId: string) {
      await giveUp(
        db,
        and(eq(schema.payment.provider, provider), eq(schema.payment.providerOrderId, orderId)),
      );
    },

    /**
     * A refund of the whole payment marks it and its registrations refunded, once. A part refund changes nothing
     * here: which registration it was for is the organizer's call, on the admin list.
     */
    async refunded(provider: PaymentProviderId, captureId: string, refundedCents: number) {
      const row = await db.query.payment.findFirst({
        where: and(
          eq(schema.payment.provider, provider),
          eq(schema.payment.providerCaptureId, captureId),
        ),
      });
      if (!row) return "unknown" as const;
      if (row.status === "duplicate") {
        // The refund the admin list asked for: the registrations belong to the other payment, so only this one changes.
        if (refundedCents < row.amountCents) return "partial" as const;
        await db
          .update(schema.payment)
          .set({ status: "refunded", refundedAt: new Date() })
          .where(and(eq(schema.payment.id, row.id), eq(schema.payment.status, "duplicate")));
        return "refunded" as const;
      }
      if (row.status === "mismatch") {
        // Taken for an amount other than the one owed: refunded in full once the refund covers what was taken.
        if (refundedCents < (row.capturedCents ?? row.amountCents)) return "partial" as const;
        await db
          .update(schema.payment)
          .set({ status: "refunded", refundedAt: new Date() })
          .where(and(eq(schema.payment.id, row.id), eq(schema.payment.status, "mismatch")));
        return "refunded" as const;
      }
      if (row.status !== "completed") return "already" as const;
      if (refundedCents < row.amountCents) return "partial" as const;
      const paid = and(eq(schema.payment.id, row.id), eq(schema.payment.status, "completed"));
      await runBatch(db, [
        db
          .update(schema.registration)
          .set({ paymentStatus: "refunded" })
          .where(
            and(
              inArray(schema.registration.id, covered(db, row.id)),
              eq(schema.registration.paymentStatus, "paid"),
              eq(schema.registration.paymentRef, captureId),
            ),
          ),
        db.update(schema.payment).set({ status: "refunded", refundedAt: new Date() }).where(paid),
      ]);
      await followMemberships(db, row.id);
      return "refunded" as const;
    },
  };
}
