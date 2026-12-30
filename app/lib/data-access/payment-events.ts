import { and, asc, eq, inArray, lt } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { Capture, PaymentProviderId } from "../payments/provider";
import type { DB } from "./core";
import { providerIs } from "./payment-flags";
import { createPaymentRecords } from "./payment-records";
import { endAttempt, giveUp } from "./payment-attempts";
import { refundCapture, type ReportedRefund } from "./payment-refunds";
import { type Payment, settle, stillOwed } from "./payments";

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
      where: and(providerIs(provider), eq(schema.payment.providerOrderId, orderId)),
    });

  const records = createPaymentRecords(db);

  return {
    ...records,
    byOrder,

    /**
     * The provider's attempts a scheduled check asks it about: those begun at least `quietMs` ago that have not ended,
     * the longest unasked first, so none is passed over when there are more than one run takes. An attempt never
     * approved in seven hours is closed first.
     */
    async unsettled(provider: PaymentProviderId, quietMs: number, now = Date.now()) {
      await giveUp(db, lt(schema.payment.createdAt, new Date(now - UNAPPROVED_ENDS_MS)));
      const rows = await db
        .select()
        .from(schema.payment)
        .where(
          and(
            providerIs(provider),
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
        // As it was read: one a capture made pending since is not opened again.
        .where(
          and(
            eq(schema.payment.id, row.id),
            eq(schema.payment.status, row.status),
            inArray(schema.payment.status, ["created", "pending"]),
          ),
        );
    },

    /** The check of this attempt failed: it goes to the back of the line as it is, so the ones behind it are asked next. */
    async checkFailed(row: Payment) {
      await db
        .update(schema.payment)
        .set({ updatedAt: new Date() })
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
            providerIs(provider),
            eq(schema.payment.providerOrderId, orderId),
            inArray(schema.payment.status, ["created", "pending"]),
          ),
        );
    },

    async completed(provider: PaymentProviderId, orderId: string, capture: Capture) {
      const row = await byOrder(provider, orderId);
      if (!row) return { outcome: "unknown" as const, paymentId: "" };
      const outcome = await settle(db, row, capture);
      // A payment recorded before fees were kept (or by a call that carried none) takes them from this capture.
      await records.fillFees(row.id, capture);
      return { outcome, paymentId: row.id };
    },

    /** The attempt ended without money; returns the payment's id when this call is what ended it, else null. */
    async failed(provider: PaymentProviderId, orderId: string) {
      const [ended] = await endAttempt(
        db,
        and(providerIs(provider), eq(schema.payment.providerOrderId, orderId)),
      ).returning({ id: schema.payment.id });
      return ended?.id ?? null;
    },
    /** A refund the provider reports (payment-refunds.ts). */
    refunded: (
      provider: PaymentProviderId,
      captureId: string,
      refundedCents: number,
      refund?: ReportedRefund,
    ) => refundCapture(db, provider, captureId, refundedCents, refund),
  };
}
