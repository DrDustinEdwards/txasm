import { logEvent } from "@dustinedwards/site-runtime/log";
import { and, eq, exists, inArray, or, sql } from "drizzle-orm";
import { chunked, rowsPerInsert } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import type { Capture, Checkout, PaymentProviderId } from "../payments/provider";
import { type Actor, type DB, NotFoundError, runBatch, ValidationError } from "./core";
import { membershipWrites } from "./membership";
import { moneyBehind, pendingPayment, PROVIDER_METHOD } from "./payment-flags";
import { balanceCentsOf, PAID_SQL } from "../registration-money";

type Payment = typeof schema.payment.$inferSelect;

/** What a checkout is for, worked out here from what the payer's registrations still owe. */
export interface CheckoutQuote {
  paymentId: string;
  amountCents: number;
  currency: string;
  count: number;
}

export type SettleOutcome = "completed" | "already" | "mismatch" | "orphan" | "duplicate";

// A capture can still land on an attempt that was given up on: the money moved, so it counts.
const OPEN = ["created", "pending", "failed"] as const;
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
        // A paid registration with a balance left is not settled: its next payment is not a second one.
        or(
          inArray(schema.registration.paymentStatus, ["refunded", "waived"]),
          and(
            eq(schema.registration.paymentStatus, "paid"),
            sql`${schema.registration.totalCents} <= ${sql.raw(PAID_SQL)}`,
          ),
        ),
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

// The money moved but not for the amount owed. The payment is marked so, with what was taken, and the registrations
// stay as they were: the organizer's list shows it, and no new checkout starts while it stands.
async function markMismatch(db: DB, row: Payment, capture: Capture): Promise<SettleOutcome> {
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
    return markMismatch(db, row, capture);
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
        inArray(schema.registration.paymentStatus, ["unpaid", "paid"]),
        eq(schema.registration.status, "active"),
      ),
    );
  // What each registration owed when the checkout began is what this payment took for it. When a registration was changed
  // since, so that it now owes another amount, the payment no longer matches what is owed: it is recorded as taken for a
  // different amount, for an organizer to settle, and nothing is marked paid.
  const lines = await db
    .select({
      id: schema.paymentRegistration.registrationId,
      cents: schema.paymentRegistration.amountCents,
    })
    .from(schema.paymentRegistration)
    .where(eq(schema.paymentRegistration.paymentId, row.id));
  const owed = new Map(lines.map((line) => [line.id, line.cents]));
  const owing = coming.filter((reg) => balanceCentsOf(reg) > 0);
  if (owing.some((reg) => balanceCentsOf(reg) !== owed.get(reg.id))) {
    return markMismatch(db, row, capture);
  }
  const memberships = (
    await Promise.all(
      coming
        .filter((reg) => reg.paymentStatus === "unpaid")
        .map((reg) => membershipWrites(db, { ...reg, paymentStatus: "paid" as const })),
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
        // Paid up to the total: what was owed, whether all of it or only the balance of a changed registration.
        paidCents: sql`${schema.registration.totalCents}`,
      })
      .where(
        and(
          inArray(schema.registration.id, covered(db, row.id)),
          inArray(schema.registration.paymentStatus, ["unpaid", "paid"]),
          // The amount this payment was for is exactly what the registration still owes.
          sql`${schema.registration.totalCents} - ${sql.raw(PAID_SQL)} = (SELECT pr.amount_cents FROM payment_registration pr WHERE pr.payment_id = ${row.id} AND pr.registration_id = registration.id)`,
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
          paidCents: schema.registration.paidCents,
          paymentStatus: schema.registration.paymentStatus,
          currency: schema.registration.currency,
        })
        .from(schema.registration)
        .where(
          and(
            eq(schema.registration.editionId, editionId),
            eq(schema.registration.registeredById, actor.userId),
            eq(schema.registration.status, "active"),
            inArray(schema.registration.paymentStatus, ["unpaid", "paid"]),
          ),
        );
      // What each still owes: all of it while unpaid, only the difference once a change raised a paid registration's total.
      const due = rows
        .map((row) => ({ ...row, owedCents: balanceCentsOf(row) }))
        .filter((row) => row.owedCents > 0);
      if (due.length === 0) throw new ValidationError("There is nothing to pay.");
      const currency = due[0].currency;
      if (due.some((row) => row.currency !== currency)) {
        throw new ValidationError("These registrations cannot be paid together. Ask an organizer.");
      }
      // Money already taken for one of them: a payment completed (or was taken for another amount) and the registration
      // does not show it, as when it was canceled and brought back. Paying again would charge twice. A paid registration
      // is accounted for by its completed payments, so only an amount that differed counts for it.
      const unpaidIds = due.filter((row) => row.paymentStatus === "unpaid").map((row) => row.id);
      const paidIds = due.filter((row) => row.paymentStatus === "paid").map((row) => row.id);
      if (
        (await moneyBehind(db, unpaidIds)).size > 0 ||
        (await moneyBehind(db, paidIds, ["mismatch"])).size > 0
      ) {
        throw new ValidationError(
          "A payment for one of these registrations was already received. Ask an organizer to check it, so you are not charged twice.",
        );
      }
      // An earlier attempt whose capture was tried and not answered may have taken the money already. Wait for it:
      // the webhook or the payer's return settles it, and a second checkout now could charge them twice.
      if (
        await pendingPayment(
          db,
          due.map((row) => row.id),
          actor.userId,
        )
      ) {
        throw new ValidationError(
          "Your earlier payment for this meeting is still being confirmed. Wait a few minutes and check this page before paying again, so you are not charged twice.",
        );
      }
      const id = crypto.randomUUID();
      const amountCents = due.reduce((sum, row) => sum + row.owedCents, 0);
      const opened = await open({ paymentId: id, amountCents, currency, count: due.length });

      const lines = due.map((row) => ({
        paymentId: id,
        registrationId: row.id,
        amountCents: row.owedCents,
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
      const owing = (
        await db
          .select()
          .from(schema.registration)
          .where(
            and(
              inArray(schema.registration.id, covered(db, row.id)),
              eq(schema.registration.status, "active"),
              inArray(schema.registration.paymentStatus, ["unpaid", "paid"]),
            ),
          )
      ).filter((reg) => balanceCentsOf(reg) > 0);
      const lines = await db
        .select({
          id: schema.paymentRegistration.registrationId,
          cents: schema.paymentRegistration.amountCents,
        })
        .from(schema.paymentRegistration)
        .where(eq(schema.paymentRegistration.paymentId, row.id));
      const asked = new Map(lines.map((line) => [line.id, line.cents]));
      if (
        owing.length !== lines.length ||
        owing.some((reg) => balanceCentsOf(reg) !== asked.get(reg.id))
      ) {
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
      // What the registration holds less what this payment took for it; refunded in full once nothing is left, still paid
      // while an earlier or later payment of a changed registration stands.
      const took = sql`(SELECT pr.amount_cents FROM payment_registration pr WHERE pr.payment_id = ${row.id} AND pr.registration_id = registration.id)`;
      const left = sql`max(0, ${sql.raw(PAID_SQL)} - ${took})`;
      await runBatch(db, [
        db
          .update(schema.registration)
          .set({
            paidCents: left,
            refundDueCents: sql`min(${schema.registration.refundDueCents}, ${left})`,
            paymentStatus: sql`CASE WHEN ${left} = 0 THEN 'refunded' ELSE registration.payment_status END`,
          })
          .where(
            and(
              inArray(schema.registration.id, covered(db, row.id)),
              eq(schema.registration.paymentStatus, "paid"),
            ),
          ),
        db.update(schema.payment).set({ status: "refunded", refundedAt: new Date() }).where(paid),
      ]);
      await followMemberships(db, row.id);
      return "refunded" as const;
    },
  };
}
