import assert from "node:assert/strict";
import { finishCheckout, handlePaymentWebhook } from "../app/lib/payments/checkout.server";
import type { PaymentNoticeKind } from "../app/lib/payments/reconcile.server";
import {
  da,
  db,
  events,
  mentor,
  ORIGIN,
  paypal,
  provider,
  register,
  SIGNED,
  start,
} from "./payment-world";

// What the dispute, reversal and refund tests share: PayPal's events as the Disputes and Payments APIs describe them,
// a webhook that records the mail it would send, and one registration paid online.
export const mails: Array<[string, PaymentNoticeKind | undefined, string | undefined]> = [];
const receipt = async (paymentId: string, kind?: PaymentNoticeKind, caseId?: string) => {
  mails.push([paymentId, kind, caseId]);
};

export const hook = (
  event: unknown,
  headers: Record<string, string> = SIGNED,
  via: typeof events = events,
) =>
  handlePaymentWebhook(
    via,
    provider(),
    "paypal",
    new Request(`${ORIGIN}/api/payments/paypal/webhook`, {
      method: "POST",
      headers,
      body: JSON.stringify(event),
    }),
    receipt,
  );

let serial = 0;
// A dispute resource as PayPal's Disputes API describes it, wrapped in its event.
export const dispute = (
  type: "CREATED" | "UPDATED" | "RESOLVED",
  captureId: string,
  extra: Record<string, unknown> = {},
  id = `WH-D${++serial}`,
) => ({
  id,
  event_type: `CUSTOMER.DISPUTE.${type}`,
  resource_type: "dispute",
  resource: {
    dispute_id: `PP-D-${captureId}`,
    status: type === "RESOLVED" ? "RESOLVED" : "WAITING_FOR_SELLER_RESPONSE",
    dispute_life_cycle_stage: "CHARGEBACK",
    reason: "MERCHANDISE_OR_SERVICE_NOT_RECEIVED",
    dispute_amount: { currency_code: "USD", value: "45.50" },
    seller_response_due_date: "2027-03-01T00:00:00.000Z",
    disputed_transactions: [{ seller_transaction_id: captureId, invoice_number: "" }],
    ...extra,
  },
});
export const reversal = (captureId: string, value = "45.50", id = `WH-R${++serial}`) => ({
  id,
  event_type: "PAYMENT.CAPTURE.REVERSED",
  resource: {
    id: `REV-${id}`,
    amount: { currency_code: "USD", value },
    links: [{ rel: "up", href: `https://api-m.paypal.com/v2/payments/captures/${captureId}` }],
  },
});

// One registration paid online, its capture id.
export async function paid(count = 1) {
  for (let i = 0; i < count; i += 1) await register(mentor);
  const started = await start(mentor);
  assert.equal(await finishCheckout(da, provider(), mentor, started.paymentId, false), "paid");
  return { ...started, captureId: paypal.orders.get(started.orderId)?.captureId ?? "" };
}
export const disputeRows = (paymentId: string): Promise<{ results: Record<string, unknown>[] }> =>
  db
    .prepare("SELECT * FROM payment_dispute WHERE payment_id = ?")
    .bind(paymentId)
    .all<Record<string, unknown>>();
export const refunds = async (registrationId: string) =>
  (
    await db
      .prepare(
        "SELECT amount_cents FROM registration_entry WHERE registration_id = ? AND kind = 'refund'",
      )
      .bind(registrationId)
      .all<{ amount_cents: number }>()
  ).results.map((row: { amount_cents: number }) => row.amount_cents);
