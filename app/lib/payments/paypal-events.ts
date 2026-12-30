// PayPal's webhook events read into what the site acts on. Field names follow PayPal's published shapes: the capture and
// refund resources of Payments v2 (payments.json 2.12: capture.seller_receivable_breakdown, refund.links), the dispute
// resource of Disputes v1.11 (customer_disputes_v1.json: dispute_id, status, dispute_life_cycle_stage, reason,
// dispute_amount, disputed_transactions[].seller_transaction_id / invoice_number, dispute_outcome.outcome_code /
// amount_refunded, seller_response_due_date), and the event envelope (id, event_type, summary, resource) as in PayPal's
// sample at https://developer.paypal.com/api/rest/webhooks/rest/ . Event names:
// https://developer.paypal.com/api/rest/webhooks/event-names/ .
import {
  decimalToCents,
  PaymentProviderError,
  type PaymentEvent,
  type WebhookDelivery,
} from "./provider";

export type Json = Record<string, unknown>;
export const obj = (value: unknown): Json =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
export const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(obj) : []);
export const str = (value: unknown) => (typeof value === "string" ? value : "");

export const cents = (money: unknown) => decimalToCents(obj(money).value);
export const orNull = (n: number) => (Number.isFinite(n) ? n : null);

// The id, amount and currency of a completed capture, and what PayPal kept of it. One that cannot be read is an error,
// never a guess: the money moved, so the caller keeps the attempt open and asks again. The fee is read when it is there
// (it is absent while a capture is pending) and is null otherwise: a missing fee never fails a payment.
export function taken(capture: Json) {
  const amount = obj(capture.amount);
  const read = {
    captureId: str(capture.id),
    amountCents: decimalToCents(amount.value),
    currency: str(amount.currency_code).toLowerCase(),
  };
  if (!read.captureId || !Number.isFinite(read.amountCents) || !read.currency)
    throw new PaymentProviderError("PayPal reported a capture that cannot be read");
  const breakdown = obj(capture.seller_receivable_breakdown);
  return {
    ...read,
    feeCents: orNull(cents(breakdown.paypal_fee)),
    netCents: orNull(cents(breakdown.net_amount)),
  };
}

// The capture a refund or reversal resource points to, by its links: a refund's "up" link is the capture; a capture
// resource's own "self" link is. (A capture's "up" link is its order, which is not what is wanted here.)
function captureIdOf(resource: Json) {
  const links = list(resource.links);
  const href = (rel: string) =>
    str(
      links.find((link) => link.rel === rel && str(link.href).includes("/v2/payments/captures/"))
        ?.href,
    );
  return (href("up") || href("self")).split("/").pop() ?? "";
}

function disputeOf(
  step: "created" | "updated" | "resolved",
  resource: Json,
  sentAt: string,
): PaymentEvent | null {
  const disputeId = str(resource.dispute_id);
  const transaction = obj(list(resource.disputed_transactions)[0]);
  const amount = obj(resource.dispute_amount);
  const outcome = obj(resource.dispute_outcome);
  const returned =
    outcome.amount_refunded === undefined ? null : orNull(cents(outcome.amount_refunded));
  const due = Date.parse(str(resource.seller_response_due_date));
  const changed = Date.parse(str(resource.update_time) || sentAt);
  if (!disputeId || !str(resource.status)) return null;
  return {
    kind: "dispute",
    step,
    disputeId,
    captureId: str(transaction.seller_transaction_id),
    invoiceId: str(transaction.invoice_number),
    status: str(resource.status),
    stage: str(resource.dispute_life_cycle_stage) || null,
    reason: str(resource.reason) || null,
    amountCents: orNull(cents(amount)),
    currency: str(amount.currency_code).toLowerCase(),
    outcome: str(outcome.outcome_code) || null,
    returnedCents: returned,
    respondBy: Number.isNaN(due) ? null : new Date(due),
    changedAt: Number.isNaN(changed) ? null : new Date(changed),
  };
}

/** One verified PayPal event, read. The envelope's own id is what makes a redelivery recognizable. */
export function readEvent(event: Json): WebhookDelivery {
  const type = str(event.event_type);
  const resource = obj(event.resource);
  const orderId = str(obj(obj(resource.supplementary_data).related_ids).order_id);
  const money =
    obj(resource.amount).value !== undefined ? resource.amount : resource.dispute_amount;
  const base = {
    eventId: str(event.id),
    type,
    resourceId: str(resource.dispute_id) || str(resource.id),
    amountCents: orNull(cents(money)),
    currency: str(obj(money).currency_code).toLowerCase() || null,
  };
  const done = (read: PaymentEvent): WebhookDelivery => ({ ...base, event: read });
  if (type === "PAYMENT.CAPTURE.COMPLETED") {
    return done(
      orderId
        ? { kind: "completed", orderId, ...taken(resource) }
        : // Money taken that names no order cannot be placed: kept for an admin.
          { kind: "unreadable", type },
    );
  }
  if (type === "PAYMENT.CAPTURE.PENDING" && orderId) return done({ kind: "pending", orderId });
  // The resource of an order event is the order itself.
  if (type === "CHECKOUT.ORDER.APPROVED" && str(resource.id)) {
    return done({ kind: "approved", orderId: str(resource.id) });
  }
  if ((type === "PAYMENT.CAPTURE.DENIED" || type === "PAYMENT.CAPTURE.DECLINED") && orderId) {
    return done({ kind: "failed", orderId });
  }
  if (type === "PAYMENT.CAPTURE.REFUNDED") {
    // The resource is the refund; its "up" link is the capture it came out of.
    const captureId = captureIdOf(resource);
    const running = obj(obj(resource.seller_payable_breakdown).total_refunded_amount);
    const total = running.value;
    const refundAmountCents = decimalToCents(obj(resource.amount).value);
    const refundedCents = total === undefined ? refundAmountCents : decimalToCents(total);
    const currency = str(obj(resource.amount).currency_code).toLowerCase();
    // With no id of its own and no running total, each delivery of it would add its amount again: it is not counted.
    // Nor is one whose own amount cannot be read (the running total is not this refund's amount), or whose running
    // total is in another currency than the refund.
    const tellable =
      (!!str(resource.id) || total !== undefined) &&
      Number.isFinite(refundAmountCents) &&
      (!str(running.currency_code) || str(running.currency_code).toLowerCase() === currency);
    if (captureId && Number.isFinite(refundedCents) && tellable) {
      return done({
        kind: "refunded",
        captureId,
        refundedCents,
        refundId: str(resource.id),
        refundAmountCents,
        currency,
        cumulative: total !== undefined,
      });
    }
    return done({ kind: "unreadable", type });
  }
  if (type === "PAYMENT.CAPTURE.REVERSED") {
    // PayPal's pages do not show this resource's body (only that it is the "Refund captured payment" family), so it is
    // read through its links and its amount, and an event that does not read that way is kept for an admin.
    const captureId = captureIdOf(resource);
    const amountCents = decimalToCents(obj(resource.amount).value);
    if (captureId && Number.isFinite(amountCents)) {
      return done({
        kind: "reversed",
        captureId,
        reversalId: str(resource.id),
        amountCents,
        currency: str(obj(resource.amount).currency_code).toLowerCase(),
      });
    }
    return done({ kind: "unreadable", type });
  }
  const step = /^CUSTOMER\.DISPUTE\.(CREATED|UPDATED|RESOLVED)$/.exec(type)?.[1]?.toLowerCase();
  if (step) {
    const read = disputeOf(
      step as "created" | "updated" | "resolved",
      resource,
      str(event.create_time),
    );
    return done(read ?? { kind: "unreadable", type });
  }
  return done({ kind: "ignored", type });
}
