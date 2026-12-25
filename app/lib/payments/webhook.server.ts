// One webhook delivery from the payment provider: verified, read, and applied to the site's records. Everything the
// provider reports that no record here matches is kept for an admin (unmatched_payment_event), never only logged.
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Payment } from "../data-access";
import { providerOf } from "../data-access";
import { disputeMoneyKey, reversalKey } from "../data-access/payment-records";
import type { DisputeEvent, ReversalEvent } from "../data-access/payment-records";
import { BUYER_FAVOR } from "../vocab";
import { type PaymentProvider, type WebhookDelivery, WebhookRefusedError } from "./provider";
import {
  type PaymentEvents,
  reconcilePayment,
  type SendReceipt,
  settled,
} from "./reconcile.server";

// What an admin is told when an event's money is in another currency than its payment's: nothing is applied.
const OTHER_CURRENCY = "the event is in another currency than the payment: nothing was applied";

// The payment a capture belongs to. A capture the site has not recorded yet (its completion is still on the way) is
// looked up at the provider: if it belongs to one of ours, that payment is settled first.
async function paymentOfCapture(
  events: PaymentEvents,
  provider: PaymentProvider,
  captureId: string,
  receipt: SendReceipt | undefined,
): Promise<Payment | undefined> {
  if (!captureId) return undefined;
  const known = await events.byCapture(provider.id, captureId);
  if (known) return known;
  const orderId = await provider.orderOfCapture(captureId);
  const row = orderId ? await events.byOrder(provider.id, orderId) : undefined;
  if (!row) return undefined;
  await reconcilePayment(events, provider, row, receipt);
  return events.byCapture(provider.id, captureId);
}

// Money a dispute or reversal gave back to the payer goes through the refund path of any refund, so a full return marks the
// payment refunded and gives each registration its share, and a part return waits on the organizers' assignment. One
// amount for each case (its key), so a repeat changes nothing: it is applied on every delivery, before the case is
// recorded or the organizers mailed, so a delivery that failed half way is finished by PayPal's retry.
const returned = (
  events: PaymentEvents,
  provider: PaymentProvider,
  captureId: string,
  key: string,
  cents: number,
) =>
  events.refunded(provider.id, captureId, cents, {
    id: key,
    amountCents: cents,
    cumulative: false,
    chargeback: true,
  });

/** Whether an event's currency is the payment's (an event that names none is taken to be). */
const sameCurrency = (row: Payment, currency: string | null) =>
  !currency || currency.toLowerCase() === row.currency.toLowerCase();

async function applyDispute(
  events: PaymentEvents,
  provider: PaymentProvider,
  row: Payment,
  d: DisputeEvent,
  receipt: SendReceipt | undefined,
) {
  // The payment's own capture first: a dispute found by its invoice number can name another transaction.
  const captureId = row.providerCaptureId || d.captureId;
  const resolving = d.step === "resolved" || d.status === "RESOLVED";
  const key = disputeMoneyKey(d.disputeId);
  const lost =
    resolving &&
    d.returnedCents &&
    (await returned(events, provider, captureId, key, d.returnedCents)) === "unknown";
  const result = await events.dispute(row, d);
  if (result.outcome === "opened") await receipt?.(row.id, "dispute_opened", d.disputeId);
  if (result.outcome === "resolved") await receipt?.(row.id, "dispute_resolved", d.disputeId);
  return lost ? "unknown" : result.outcome;
}

async function applyReversal(
  events: PaymentEvents,
  provider: PaymentProvider,
  row: Payment,
  r: ReversalEvent,
  receipt: SendReceipt | undefined,
) {
  await returned(events, provider, r.captureId, reversalKey(r), r.amountCents);
  const result = await events.reversal(row, r);
  if (result === "recorded") await receipt?.(row.id, "reversed", reversalKey(r));
  return result;
}

/**
 * What a verified delivery does to the site's records. The webhook route reaches it after the provider's signature held;
 * a test meeting's simulated refund, dispute and reversal (test-events.server.ts) reach it with an event made on the
 * server, so a simulated event takes the very path a real one does.
 */
export async function applyDelivery(
  events: PaymentEvents,
  provider: PaymentProvider,
  delivery: WebhookDelivery,
  receipt?: SendReceipt,
): Promise<void> {
  const { event } = delivery;
  let outcome: string = event.kind;
  // Why the event is kept for an admin, when it is.
  let unplaced: string | null = null;
  if (event.kind === "completed") {
    const result = await events.completed(provider.id, event.orderId, event);
    if (result.outcome !== "unknown") await settled(result.outcome, result.paymentId, receipt);
    else unplaced = "no payment here has this order";
    outcome = result.outcome;
  } else if (event.kind === "failed") {
    const ended = await events.failed(provider.id, event.orderId);
    if (ended) await receipt?.(ended, "denied");
  } else if (event.kind === "pending") {
    await events.pending(provider.id, event.orderId);
  } else if (event.kind === "approved") {
    // The payer approved: take the money now, whether or not they come back to the site. A provider that cannot be
    // reached throws, and the 500 has the delivery sent again.
    const row = await events.byOrder(provider.id, event.orderId);
    const open = row?.status === "created" || row?.status === "pending";
    outcome =
      row && open ? (await reconcilePayment(events, provider, row, receipt)).state : "unknown";
  } else if (event.kind === "refunded") {
    const refund = {
      id: event.refundId,
      amountCents: event.refundAmountCents,
      cumulative: event.cumulative,
    };
    const known = await events.byCapture(provider.id, event.captureId);
    if (known && !sameCurrency(known, event.currency)) {
      outcome = "currency";
      unplaced = OTHER_CURRENCY;
    } else {
      outcome = await events.refunded(provider.id, event.captureId, event.refundedCents, refund);
      if (outcome === "unknown") {
        // A refund of a capture the site has not recorded: its completion may still be on the way. The provider says
        // which checkout the capture belongs to; if it is one of ours, it is settled first and the refund applied.
        const row = await paymentOfCapture(events, provider, event.captureId, receipt);
        if (row && !sameCurrency(row, event.currency)) {
          outcome = "currency";
          unplaced = OTHER_CURRENCY;
        } else if (row) {
          outcome = await events.refunded(
            provider.id,
            event.captureId,
            event.refundedCents,
            refund,
          );
        }
        if (outcome === "unknown") unplaced = "no payment here has this capture";
      }
    }
  } else if (event.kind === "reversed") {
    const row = await paymentOfCapture(events, provider, event.captureId, receipt);
    if (row && !sameCurrency(row, event.currency)) {
      outcome = "currency";
      unplaced = OTHER_CURRENCY;
    } else {
      outcome = row ? await applyReversal(events, provider, row, event, receipt) : "unknown";
      if (!row) unplaced = "no payment here has this capture";
    }
  } else if (event.kind === "dispute") {
    // Found by the transaction the dispute names, else by the invoice number the checkout carried (the payment's id).
    let row = await paymentOfCapture(events, provider, event.captureId, receipt);
    if (!row && event.invoiceId) {
      row = await events.byId(event.invoiceId);
      // Not settled here yet: the provider says what was taken first.
      if (row && !row.providerCaptureId && providerOf(row) === provider.id) {
        await reconcilePayment(events, provider, row, receipt);
        row = await events.byId(event.invoiceId);
      }
    }
    if (!row || providerOf(row) !== provider.id) {
      outcome = "unknown";
      unplaced = "no payment here has this transaction";
    } else if (!sameCurrency(row, event.currency)) {
      outcome = "currency";
      unplaced = OTHER_CURRENCY;
    } else {
      outcome = await applyDispute(events, provider, row, event, receipt);
      // Resolved for the payer with no amount to record: money may have gone back that the site cannot see, so an admin
      // is told and the payment stays flagged until an organizer marks the case handled.
      if (outcome === "unknown") unplaced = "money went back for a payment with no capture here";
      else if (
        (event.step === "resolved" || event.status === "RESOLVED") &&
        event.outcome === BUYER_FAVOR &&
        !event.returnedCents
      ) {
        unplaced = "resolved for the payer, but PayPal gave no amount returned: check PayPal";
      }
    }
  } else if (event.kind === "unreadable") {
    unplaced = "the event could not be read";
  }
  if (unplaced) await events.unmatched(provider.id, delivery, unplaced);
  logEvent(
    "payment_webhook",
    { provider: provider.id, kind: event.kind, outcome },
    // Money the provider reports that no record here matches is never passed over quietly.
    unplaced ? { level: "error" } : undefined,
  );
}

/**
 * One webhook delivery. 400 when the signature does not hold; 200 for everything the provider need not send again,
 * including events about payments this site does not know (those are stored for an admin); a thrown error (500) asks the
 * provider to retry.
 */
export async function handlePaymentWebhook(
  events: PaymentEvents,
  provider: PaymentProvider | null,
  named: string | undefined,
  request: Request,
  receipt?: SendReceipt,
): Promise<Response> {
  if (!provider || provider.id !== named) return new Response("Not found", { status: 404 });
  let delivery: WebhookDelivery;
  try {
    delivery = await provider.readWebhook(request);
  } catch (error) {
    if (!(error instanceof WebhookRefusedError)) throw error;
    // Every delivery refused means a wrong webhook id or a forger; either way someone must look.
    logEvent("payment_webhook_refused", { provider: provider.id }, { level: "error" });
    return new Response("Signature not verified", { status: 400 });
  }
  await applyDelivery(events, provider, delivery, receipt);
  return new Response(null, { status: 204 });
}
