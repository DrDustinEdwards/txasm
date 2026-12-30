import { and, asc, eq, inArray, isNotNull, isNull, lt, lte } from "drizzle-orm";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import * as schema from "../../db/schema";
import type { PaymentEvent, PaymentProviderId, WebhookDelivery } from "../payments/provider";
import type { DB } from "./core";
import { feeOf, providerIs, storedProvider } from "./payment-flags";
import type { Payment } from "./payments";

export type DisputeEvent = Extract<PaymentEvent, { kind: "dispute" }>;
export type ReversalEvent = Extract<PaymentEvent, { kind: "reversed" }>;

// How long the scheduled check leaves a payment whose fee it asked about and the provider did not give.
const FEE_ASK_AGAIN_MS = 24 * 60 * 60 * 1000;

// The keys a dispute's and a reversal's money is written under in payment_refund, one per case, beside the seller's own
// refunds (whose ids are PayPal's and never hold a colon): two disputes on one capture both count.
export const disputeMoneyKey = (disputeId: string) => `dispute:${disputeId}`;
export const reversalKey = (r: { reversalId: string; captureId: string }) =>
  `reversal:${r.reversalId || r.captureId}`;
/** Whether a payment_refund id is money the provider took back (a dispute or reversal) rather than a refund the seller made. */
export const isChargebackKey = (id: string) =>
  id.startsWith("dispute:") || id.startsWith("reversal:");

/**
 * What the site keeps beside a payment that is not a status of it: the fee and net the provider reported, the disputes
 * opened on it, and the verified events that matched no payment. A machine reader like the rest of payment-events.ts.
 */
export function createPaymentRecords(db: DB) {
  return {
    byCapture: (provider: PaymentProviderId, captureId: string) =>
      db.query.payment.findFirst({
        where: and(providerIs(provider), eq(schema.payment.providerCaptureId, captureId)),
      }),

    byId: (id: string) => db.query.payment.findFirst({ where: eq(schema.payment.id, id) }),

    /** Writes the fee and net a capture reported, only where the payment has none yet. */
    async fillFees(
      paymentId: string,
      capture: { feeCents?: number | null; netCents?: number | null },
    ) {
      const fee = feeOf(capture);
      if (fee.feeCents === undefined) return;
      await db
        .update(schema.payment)
        .set(fee)
        .where(and(eq(schema.payment.id, paymentId), isNull(schema.payment.feeCents)));
    },

    /**
     * The provider's payments that took money and have no fee on file (recorded before fees were kept), for the scheduled
     * check to ask it about: the longest unasked first, and none asked again within a day.
     */
    async withoutFees(provider: PaymentProviderId, limit: number, now = Date.now()) {
      return db
        .select()
        .from(schema.payment)
        .where(
          and(
            providerIs(provider),
            inArray(schema.payment.status, ["completed", "duplicate", "mismatch", "refunded"]),
            isNotNull(schema.payment.providerCaptureId),
            isNull(schema.payment.feeCents),
            lt(schema.payment.updatedAt, new Date(now - FEE_ASK_AGAIN_MS)),
          ),
        )
        .orderBy(asc(schema.payment.updatedAt))
        .limit(limit);
    },

    /** The provider was asked and gave no fee: the payment goes to the back of the line. */
    async askedFees(paymentId: string) {
      await db
        .update(schema.payment)
        .set({ updatedAt: new Date() })
        .where(eq(schema.payment.id, paymentId));
    },

    /**
     * A dispute event for a payment. "opened" and "resolved" are the first time this site hears of the dispute that way
     * (the caller mails the organizers once); "updated" refreshes it; "already" is an event that arrives after the
     * dispute was resolved, which never opens it again, or one older than the case on file. The row's updated_at is the
     * provider's own time for the case.
     */
    async dispute(row: Payment, d: DisputeEvent) {
      const resolved = d.step === "resolved" || d.status === "RESOLVED";
      const values = {
        status: d.status,
        stage: d.stage,
        reason: d.reason,
        outcome: d.outcome,
        amountCents: d.amountCents,
        currency: d.currency || row.currency,
        respondBy: d.respondBy,
        updatedAt: d.changedAt ?? new Date(),
        ...(resolved ? { resolvedAt: new Date(), returnedCents: d.returnedCents ?? 0 } : {}),
      };
      const [made] = await db
        .insert(schema.paymentDispute)
        .values({
          paymentId: row.id,
          editionId: row.editionId,
          kind: "dispute",
          providerDisputeId: d.disputeId,
          ...values,
        })
        .onConflictDoNothing()
        .returning({ id: schema.paymentDispute.id });
      if (made) return { outcome: resolved ? ("resolved" as const) : ("opened" as const) };
      // Only an unresolved dispute is changed, decided in the statement itself so two deliveries cannot both resolve it.
      const [changed] = await db
        .update(schema.paymentDispute)
        .set(values)
        .where(
          and(
            eq(schema.paymentDispute.providerDisputeId, d.disputeId),
            isNull(schema.paymentDispute.resolvedAt),
            // A late delivery of an older state changes nothing; the resolution always counts.
            resolved || !d.changedAt
              ? undefined
              : lte(schema.paymentDispute.updatedAt, d.changedAt),
          ),
        )
        .returning({ id: schema.paymentDispute.id });
      if (!changed) {
        // Resolved with no amount given, and a later delivery gives one: the case takes it.
        if (!resolved || !d.returnedCents) return { outcome: "already" as const };
        const [filled] = await db
          .update(schema.paymentDispute)
          .set({ returnedCents: d.returnedCents, updatedAt: new Date() })
          .where(
            and(
              eq(schema.paymentDispute.providerDisputeId, d.disputeId),
              eq(schema.paymentDispute.returnedCents, 0),
            ),
          )
          .returning({ id: schema.paymentDispute.id });
        return { outcome: filled ? ("updated" as const) : ("already" as const) };
      }
      return { outcome: resolved ? ("resolved" as const) : ("updated" as const) };
    },

    /** A capture the provider reversed: recorded once, with the money that left. */
    async reversal(row: Payment, r: ReversalEvent) {
      const [made] = await db
        .insert(schema.paymentDispute)
        .values({
          paymentId: row.id,
          editionId: row.editionId,
          kind: "reversal",
          providerDisputeId: reversalKey(r),
          status: "REVERSED",
          amountCents: r.amountCents,
          currency: r.currency || row.currency,
          returnedCents: r.amountCents,
          resolvedAt: new Date(),
        })
        .onConflictDoNothing()
        .returning({ id: schema.paymentDispute.id });
      return made ? ("recorded" as const) : ("already" as const);
    },

    /**
     * The refund and chargeback figures of a payment add up to more than was captured: the payment keeps the captured
     * amount, and an admin is told the figures disagree (once for each distinct sum).
     */
    async figuresDisagree(row: Payment, sumCents: number, capCents: number) {
      const cap = formatMoney(capCents, row.currency);
      await db
        .insert(schema.unmatchedPaymentEvent)
        .values({
          provider: row.provider,
          providerEventId: `figures:${row.id}:${sumCents}`,
          eventType: "REFUND_FIGURES",
          resourceId: row.providerCaptureId ?? row.id,
          amountCents: sumCents,
          currency: row.currency,
          summary: `Refunds and disputes for ${row.providerCaptureId ?? row.id} add up to ${formatMoney(sumCents, row.currency)}, more than the ${cap} captured: ${cap} is recorded. Check PayPal.`,
          receivedAt: new Date(),
        })
        .onConflictDoNothing();
    },

    /**
     * Keeps a verified event that matched no payment, once by the provider's event id. The summary is written here from
     * the event's type, ids and amount; nothing of the payload (no payer name or email) is stored.
     */
    async unmatched(provider: PaymentProviderId, delivery: WebhookDelivery, why: string) {
      const amount =
        delivery.amountCents === null
          ? ""
          : ` of ${formatMoney(delivery.amountCents, delivery.currency ?? "usd")}`;
      await db
        .insert(schema.unmatchedPaymentEvent)
        .values({
          provider: storedProvider(provider),
          providerEventId: delivery.eventId || `${delivery.type}:${delivery.resourceId}`,
          eventType: delivery.type,
          resourceId: delivery.resourceId,
          amountCents: delivery.amountCents,
          currency: delivery.currency,
          summary: `${delivery.type} ${delivery.resourceId}${amount}: ${why}`,
          receivedAt: new Date(),
        })
        .onConflictDoNothing();
    },
  };
}
