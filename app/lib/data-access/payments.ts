import { logEvent } from "@dustinedwards/site-runtime/log";
import { and, eq, exists, inArray } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { Capture, Checkout, PaymentProviderId } from "../payments/provider";
import { type Actor, type DB, NotFoundError, runBatch, ValidationError } from "./core";
import { membershipWrites } from "./membership";

type Payment = typeof schema.payment.$inferSelect;

/** What a checkout is for, worked out here from the payer's unpaid registrations. */
export interface CheckoutQuote {
  paymentId: string;
  amountCents: number;
  currency: string;
  count: number;
}

export type SettleOutcome = "completed" | "already" | "mismatch" | "orphan";

// How a registration records a payment each provider took.
const METHOD = { paypal: "paypal", stripe: "card" } as const;
// A capture can still land on an attempt that was given up on: the money moved, so it counts.
const OPEN = ["created", "failed"] as const;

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

// Marks a payment completed and its registrations paid, in one transaction that does nothing the second time: the
// return from the provider and its webhook both end here, in either order.
async function settle(db: DB, row: Payment, capture: Capture): Promise<SettleOutcome> {
  if (row.status === "completed" || row.status === "refunded") return "already";
  if (capture.amountCents !== row.amountCents || capture.currency !== row.currency) {
    logEvent("payment_mismatch", { payment: row.id, provider: row.provider }, { level: "error" });
    return "mismatch";
  }
  const now = new Date();
  const open = and(eq(schema.payment.id, row.id), inArray(schema.payment.status, OPEN));
  const [, done] = await db.batch([
    db
      .update(schema.registration)
      .set({
        paymentStatus: "paid",
        paymentMethod: METHOD[row.provider],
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
      ),
    db
      .update(schema.payment)
      .set({ status: "completed", providerCaptureId: capture.captureId, completedAt: now })
      .where(open)
      .returning({ id: schema.payment.id }),
  ]);
  if (done.length === 0) return "already";
  await followMemberships(db, row.id);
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
    .where(and(where, eq(schema.payment.status, "created")));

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
        // D1 takes 100 bound values a statement; three a line.
        ...Array.from({ length: Math.ceil(lines.length / 30) }, (_, i) =>
          db.insert(schema.paymentRegistration).values(lines.slice(i * 30, i * 30 + 30)),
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
      if (row.status === "completed" || row.status === "refunded") {
        return { payment: row, state: "done" as const };
      }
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
