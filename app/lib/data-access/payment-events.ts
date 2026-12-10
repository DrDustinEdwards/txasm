import { and, asc, eq, inArray, lt } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { Capture, PaymentProviderId } from "../payments/provider";
import { type DB, runBatch } from "./core";
import {
  covered,
  endAttempt,
  followMemberships,
  giveUp,
  type Payment,
  settle,
  stillOwed,
} from "./payments";

// A checkout never approved is closed after this long without asking the provider: PayPal keeps an unapproved order for
// 6 hours. A capture that still lands on it afterwards counts all the same (payments.ts's OPEN).
const UNAPPROVED_ENDS_MS = 7 * 60 * 60 * 1000;
// How many open attempts one scheduled check asks the provider about.
const CHECKED_PER_RUN = 10;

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
    byOrder,

    /**
     * The attempts a scheduled check asks the provider about: those begun at least `quietMs` ago that have not ended,
     * the longest unasked first, so none is passed over when there are more than one run takes. An attempt never
     * approved in seven hours is closed first.
     */
    async unsettled(quietMs: number, now = Date.now()) {
      await giveUp(db, lt(schema.payment.createdAt, new Date(now - UNAPPROVED_ENDS_MS)));
      const rows = await db
        .select()
        .from(schema.payment)
        .where(
          and(
            inArray(schema.payment.status, ["created", "pending"]),
            lt(schema.payment.createdAt, new Date(now - quietMs)),
          ),
        )
        .orderBy(asc(schema.payment.updatedAt))
        .limit(CHECKED_PER_RUN);
      return rows;
    },

    /**
     * The provider was asked and the payer has not approved: the attempt goes to the back of the line, and one held
     * as pending (its capture call failed before anything was taken) is plainly open again.
     */
    async stillOpen(row: Payment) {
      await db
        .update(schema.payment)
        .set({ status: "created", updatedAt: new Date() })
        .where(
          and(
            eq(schema.payment.id, row.id),
            inArray(schema.payment.status, ["created", "pending"]),
          ),
        );
    },

    /** Whether the attempt still matches what is owed, so its money may be taken. */
    owed: (row: Payment) => stillOwed(db, row),

    /** The provider says the capture is waiting: no second checkout starts for these registrations. */
    async pending(provider: PaymentProviderId, orderId: string) {
      // Written for one already pending too, which sends it to the back of the scheduled check's line.
      await db
        .update(schema.payment)
        .set({ status: "pending", updatedAt: new Date() })
        .where(
          and(
            eq(schema.payment.provider, provider),
            eq(schema.payment.providerOrderId, orderId),
            inArray(schema.payment.status, ["created", "pending"]),
          ),
        );
    },

    async completed(provider: PaymentProviderId, orderId: string, capture: Capture) {
      const row = await byOrder(provider, orderId);
      if (!row) return { outcome: "unknown" as const, paymentId: "" };
      return { outcome: await settle(db, row, capture), paymentId: row.id };
    },

    async failed(provider: PaymentProviderId, orderId: string) {
      await endAttempt(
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
