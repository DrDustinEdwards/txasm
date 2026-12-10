import { and, asc, eq, inArray, lt, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import type { Capture, PaymentProviderId } from "../payments/provider";
import { type DB, runBatch } from "./core";
import { PaymentBusyError, PROVIDER_METHOD } from "./payment-flags";
import { statusOf, summarize } from "../registration-money";
import { createPaymentRecords, isChargebackKey } from "./payment-records";
import { entryWrites, guardedUpdate, ledgerOf } from "./registration-ledger";
import { refusedByBatch } from "./registration-pricing";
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
/**
 * One refund the provider reports. `chargeback` is for money a dispute or a reversal took back: its id names the case
 * (disputeMoneyKey, reversalKey), it counts beside the seller's own refunds, and it is never changed by a repeat.
 */
export interface ReportedRefund {
  id: string;
  amountCents: number;
  cumulative: boolean;
  chargeback?: boolean;
}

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

  const refundedOnce = async (
    provider: PaymentProviderId,
    captureId: string,
    refundedCents: number,
    refund?: ReportedRefund,
  ) => {
    const row = await db.query.payment.findFirst({
      where: and(
        eq(schema.payment.provider, provider),
        eq(schema.payment.providerCaptureId, captureId),
      ),
    });
    if (!row) return "unknown" as const;
    const records = createPaymentRecords(db);
    // What the capture can hold: no figure of refunded money is kept above it.
    const cap = row.capturedCents ?? row.amountCents;
    let total = refundedCents;
    // A refund with no id of its own cannot be told from a repeat, but it is still money returned.
    let addsOne = false;
    if (refund && !refund.cumulative && !refund.id) {
      addsOne = true;
      // It adds to what is held, never replaces it.
      total = row.refundedCents + refund.amountCents;
    }
    if (refund?.id) {
      await db
        .insert(schema.paymentRefund)
        .values({
          paymentId: row.id,
          providerRefundId: refund.id,
          amountCents: refund.amountCents,
        })
        // A repeated delivery changes nothing.
        .onConflictDoNothing();
      const held = await db
        .select({
          id: schema.paymentRefund.providerRefundId,
          cents: schema.paymentRefund.amountCents,
        })
        .from(schema.paymentRefund)
        .where(eq(schema.paymentRefund.paymentId, row.id));
      const sum = (chargebacks: boolean) =>
        held
          .filter((entry) => isChargebackKey(entry.id) === chargebacks)
          .reduce((all, entry) => all + entry.cents, 0);
      // The seller's refunds, by the provider's running total when it gives one and by the sum of the refunds otherwise,
      // and the money taken back by disputes and reversals, one amount for each case.
      total = (refund.cumulative ? refundedCents : sum(false)) + sum(true);
    }
    if (total > cap) {
      await records.figuresDisagree(row, total, cap);
      total = cap;
    }
    // What the payment holds as refunded afterwards, worked out by the database in the same statement that writes it, so
    // two deliveries at once never lower it, and never above what was captured.
    const refundedNow = addsOne
      ? sql`min(${cap}, ${schema.payment.refundedCents} + ${refund?.amountCents ?? 0})`
      : sql`min(${cap}, max(${schema.payment.refundedCents}, ${total}))`;
    if (row.status === "duplicate") {
      // The refund the admin list asked for: the registrations belong to the other payment, so only this one changes.
      if (total < row.amountCents) return "partial" as const;
      await db
        .update(schema.payment)
        .set({ status: "refunded", refundedAt: new Date() })
        .where(and(eq(schema.payment.id, row.id), eq(schema.payment.status, "duplicate")));
      return "refunded" as const;
    }
    if (row.status === "mismatch") {
      // Taken for an amount other than the one owed: refunded in full once the refund covers what was taken.
      if (total < (row.capturedCents ?? row.amountCents)) return "partial" as const;
      await db
        .update(schema.payment)
        .set({ status: "refunded", refundedAt: new Date() })
        .where(and(eq(schema.payment.id, row.id), eq(schema.payment.status, "mismatch")));
      return "refunded" as const;
    }
    if (row.status !== "completed") return "already" as const;
    if (total < row.amountCents) {
      await db
        .update(schema.payment)
        // A delivery that arrives late carries an older, smaller total: what is held never goes down.
        .set({ refundedCents: refundedNow })
        .where(and(eq(schema.payment.id, row.id), eq(schema.payment.status, "completed")));
      return "partial" as const;
    }
    // The whole capture is refunded: each registration it paid for gets its share back as a refund entry, and is marked
    // refunded once nothing is held for it. A share an organizer already recorded as returned is not returned twice.
    const paid = and(eq(schema.payment.id, row.id), eq(schema.payment.status, "completed"));
    // Only a registration this capture paid: one with a ledger has a payment entry carrying this capture's id; one from
    // before the ledger has the capture as its payment reference. A check-paid registration the payment also covers
    // (paid by hand while this checkout was open) is not refunded by it.
    const paidByThis = new Set(
      (
        await db
          .select({ id: schema.registrationEntry.registrationId })
          .from(schema.registrationEntry)
          .where(
            and(
              eq(schema.registrationEntry.kind, "payment"),
              eq(schema.registrationEntry.providerRef, captureId),
              inArray(schema.registrationEntry.registrationId, covered(db, row.id)),
            ),
          )
      ).map((entry) => entry.id),
    );
    const covering = (
      await db
        .select()
        .from(schema.registration)
        .where(
          and(
            inArray(schema.registration.id, covered(db, row.id)),
            or(
              eq(schema.registration.paymentStatus, "paid"),
              // A registration canceled before this capture landed is not marked paid, but its ledger holds the payment.
              eq(schema.registration.status, "canceled"),
            ),
          ),
        )
    ).filter((reg) =>
      reg.balanceCents === null
        ? reg.paymentStatus === "paid" && reg.paymentRef === captureId
        : paidByThis.has(reg.id),
    );
    const lines = await db
      .select({
        id: schema.paymentRegistration.registrationId,
        cents: schema.paymentRegistration.amountCents,
      })
      .from(schema.paymentRegistration)
      .where(eq(schema.paymentRegistration.paymentId, row.id));
    const shares = new Map(lines.map((line) => [line.id, line.cents]));
    const statements: BatchItem<"sqlite">[] = [];
    for (const reg of covering) {
      const ledger = await ledgerOf(db, reg);
      const back = Math.min(shares.get(reg.id) ?? 0, summarize(ledger).receivedCents);
      if (back <= 0) continue;
      const entry = {
        kind: "refund" as const,
        amountCents: back,
        method: PROVIDER_METHOD[provider],
        paymentId: row.id,
        providerRef: captureId,
      };
      statements.push(
        ...guardedUpdate(db, reg, {
          paymentStatus: statusOf(summarize([...ledger, entry]), reg.totalCents),
        }),
        ...entryWrites(db, reg, [entry]),
      );
    }
    statements.push(
      db
        .update(schema.payment)
        .set({
          status: "refunded",
          refundedAt: new Date(),
          refundedCents: refundedNow,
        })
        .where(paid),
    );
    await runBatch(db, statements);
    await followMemberships(db, row.id);
    return "refunded" as const;
  };

  const records = createPaymentRecords(db);

  return {
    ...records,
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
      const outcome = await settle(db, row, capture);
      // A payment recorded before fees were kept (or by a call that carried none) takes them from this capture.
      await records.fillFees(row.id, capture);
      return { outcome, paymentId: row.id };
    },

    /** The attempt ended without money; returns the payment's id when this call is what ended it, else null. */
    async failed(provider: PaymentProviderId, orderId: string) {
      const [ended] = await endAttempt(
        db,
        and(eq(schema.payment.provider, provider), eq(schema.payment.providerOrderId, orderId)),
      ).returning({ id: schema.payment.id });
      return ended?.id ?? null;
    },
    /**
     * A refund the provider reports. One of the whole capture marks the payment refunded and gives every covered
     * registration its share back as a refund entry, once. A part refund is kept on the payment and each registration's
     * list shows "refund received, not assigned" until an organizer records whose it was (registration-admin.ts).
     *
     * `refundedCents` is what the provider says is refunded in all, when it says. When it does not, `refund` is the one
     * refund this delivery reports (its own id and amount) and the total is the sum of the refunds recorded under their
     * ids: a repeated delivery adds nothing, and two part refunds add up.
     */
    async refunded(
      provider: PaymentProviderId,
      captureId: string,
      refundedCents: number,
      refund?: ReportedRefund,
    ) {
      // A registration written to meanwhile refuses the batch (guardedUpdate); the next pass reads it again.
      for (let pass = 0; ; pass += 1) {
        try {
          return await refundedOnce(provider, captureId, refundedCents, refund);
        } catch (error) {
          if (!refusedByBatch(error)) throw error;
          if (pass >= 2) {
            const known = await db.query.payment.findFirst({
              columns: { id: true },
              where: and(
                eq(schema.payment.provider, provider),
                eq(schema.payment.providerCaptureId, captureId),
              ),
            });
            throw new PaymentBusyError(known?.id ?? captureId);
          }
        }
      }
    },
  };
}
