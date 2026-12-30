// A test meeting's simulated refund, dispute and reversal on a Test Payment (docs/test-meeting.md). Each builds the event
// the provider would send and hands it to applyDelivery, the very code the webhook runs, so the payment, the registrations'
// ledgers, the notices and the Payments page change exactly as for a real one.
import type { Actor, DataAccess, getPaymentEvents } from "../data-access";
import { type PaymentProvider, type WebhookDelivery } from "./provider";
import type { SendReceipt } from "./reconcile.server";
import { applyDelivery } from "./webhook.server";
import { type Simulation } from "./test-simulations";

const dayMs = 86_400_000;

export async function simulatePayment(
  da: DataAccess,
  events: ReturnType<typeof getPaymentEvents>,
  testProvider: PaymentProvider,
  actor: Actor,
  editionId: string,
  paymentId: string,
  kind: Simulation,
  receipt?: SendReceipt,
  now = new Date(),
): Promise<void> {
  const row = await da.testMeetings.simulable(actor, editionId, paymentId);
  const captureId = row.providerCaptureId ?? "";
  const amountCents = row.capturedCents ?? row.amountCents;
  const currency = row.currency;
  const base = { amountCents, currency };
  const delivery = (
    id: string,
    type: string,
    event: WebhookDelivery["event"],
  ): WebhookDelivery => ({
    eventId: id,
    type,
    resourceId: captureId,
    ...base,
    event,
  });
  const made =
    kind === "refund"
      ? delivery(`test_refund_${paymentId}`, "PAYMENT.CAPTURE.REFUNDED", {
          kind: "refunded",
          captureId,
          refundedCents: amountCents,
          refundId: `test_refund_${paymentId}`,
          refundAmountCents: amountCents,
          currency,
          cumulative: true,
        })
      : kind === "reversal"
        ? delivery(`test_reversal_${paymentId}`, "PAYMENT.CAPTURE.REVERSED", {
            kind: "reversed",
            captureId,
            reversalId: `test_reversal_${paymentId}`,
            amountCents,
            currency,
          })
        : delivery(`test_dispute_${paymentId}`, "CUSTOMER.DISPUTE.CREATED", {
            kind: "dispute",
            step: "created",
            disputeId: `test_dispute_${paymentId}`,
            captureId,
            invoiceId: paymentId,
            status: "OPEN",
            stage: "CHARGEBACK",
            reason: "MERCHANDISE_OR_SERVICE_NOT_AS_DESCRIBED",
            amountCents,
            currency,
            outcome: null,
            returnedCents: null,
            respondBy: new Date(now.getTime() + 10 * dayMs),
            changedAt: null,
          });
  await applyDelivery(events, testProvider, made, receipt);
}
