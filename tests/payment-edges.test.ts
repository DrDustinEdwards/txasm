import { test } from "node:test";
import assert from "node:assert/strict";
import { finishCheckout, reconcileOpenPayments } from "../app/lib/payments/checkout.server";
import type { PaymentNoticeKind } from "../app/lib/payments/reconcile.server";
import { paymentCsvRow } from "../app/lib/payment-list-view";
import { BUYER_FAVOR } from "../app/lib/vocab";
import { dispute, hook, mails, paid } from "./dispute-events";
import {
  admin,
  captureCompleted,
  da,
  db,
  EDITION,
  events,
  mentor,
  other,
  payment,
  paymentWorld,
  paypal,
  provider,
  register,
  registrations,
  start,
} from "./payment-world";

// Payments whose news comes late, out of order, or names something else (docs/payments.md).
paymentWorld();

const unmatched = async (eventId: string) =>
  await db
    .prepare("SELECT summary FROM unmatched_payment_event WHERE provider_event_id = ?")
    .bind(eventId)
    .first<{ summary: string }>();
const moneyOf = async () => (await registrations(mentor))[0]!;

// Each way the site can first read a payment PayPal has already given back.
const firstReads: Array<[string, (paymentId: string, orderId: string) => Promise<unknown>]> = [
  ["the scheduled check", () => reconcileOpenPayments(events, provider(), 0, keepMail)],
  [
    "the payer's return",
    (paymentId) => finishCheckout(da, provider(), mentor, paymentId, false, keepMail),
  ],
  [
    "the approval webhook",
    (_, orderId) => hook({ event_type: "CHECKOUT.ORDER.APPROVED", resource: { id: orderId } }),
  ],
];
const keepMail = async (id: string, kind?: PaymentNoticeKind) => {
  mails.push([id, kind, undefined]);
};
for (const [how, read] of firstReads) {
  test(`a payment refunded before the site first reads it, by ${how}, is refunded, not denied`, async () => {
    mails.length = 0;
    await register(mentor);
    const first = await start(mentor);
    const held = paypal.orders.get(first.orderId)!;
    Object.assign(held, { captured: true, captureStatus: "REFUNDED" });
    await read(first.paymentId, first.orderId);
    const row = await payment(first.paymentId);
    assert.equal(row?.status, "refunded");
    assert.equal(row?.refunded_cents, 4550);
    assert.equal((await moneyOf()).paymentStatus, "refunded");
    assert.deepEqual(mails, []);
  });
}

test("money lost in a dispute found by our invoice number is returned on that payment", async () => {
  const lost = (paymentId: string, name: string) =>
    dispute(
      "RESOLVED",
      `OTHER-${name}`,
      {
        disputed_transactions: [
          { seller_transaction_id: `OTHER-${name}`, invoice_number: paymentId },
        ],
        dispute_outcome: {
          outcome_code: BUYER_FAVOR,
          amount_refunded: { currency_code: "USD", value: "45.50" },
        },
      },
      `WH-INV-${name}`,
    );
  const taken = await paid();
  await hook(lost(taken.paymentId, "A"));
  assert.equal((await payment(taken.paymentId))?.refunded_cents, 4550);
  assert.equal((await moneyOf()).paymentStatus, "refunded");

  // The payment is not settled here yet: PayPal is asked what was taken, then the money is returned.
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
  await register(mentor);
  const late = await start(mentor);
  paypal.orders.get(late.orderId)!.captured = true;
  await hook(lost(late.paymentId, "B"));
  assert.equal((await payment(late.paymentId))?.status, "refunded");

  // Nothing was taken here: kept for an admin.
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
  await register(mentor);
  const open = await start(mentor);
  await hook(lost(open.paymentId, "C"));
  assert.match((await unmatched("WH-INV-C"))?.summary ?? "", /money went back/);
});

test("a completed capture that names no order is kept for an admin", async () => {
  const event = captureCompleted("", "45.50", "CAP-NO-ORDER", "WH-NO-ORDER");
  await hook({ ...event, resource: { ...event.resource, supplementary_data: {} } });
  assert.ok(await unmatched("WH-NO-ORDER"));
});

test("Test Payments do not keep real ones out of the scheduled check", async () => {
  await db.batch(
    Array.from({ length: 12 }, (_, i) =>
      db
        .prepare(
          "INSERT INTO payment (id, edition_id, payer_id, provider, pretend, provider_order_id, amount_cents, currency, status, created_at, updated_at) VALUES (?, 'ed-open', 'u-other', 'paypal', 1, ?, 100, 'usd', 'created', ?, 1)",
        )
        .bind(`pay-pretend-${i}`, `PRETEND-${i}`, Date.now() - 60_000),
    ),
  );
  await register(mentor);
  const real = await start(mentor);
  paypal.orders.get(real.orderId)!.approved = true;
  await reconcileOpenPayments(events, provider(), 0);
  assert.equal((await payment(real.paymentId))?.status, "completed");
  await db
    .prepare(
      "UPDATE payment SET status = 'completed', provider_capture_id = coalesce(provider_capture_id, id), updated_at = 1 WHERE id LIKE 'pay-pretend-%' OR id = ?",
    )
    .bind(real.paymentId)
    .run();
  const waiting = await events.withoutFees("paypal", 5);
  assert.deepEqual(
    waiting.map((row) => row.id),
    [real.paymentId],
  );
});

test("a payment approved for something no longer owed is not taken, and its payer is told so", async () => {
  mails.length = 0;
  const { id } = await register(other);
  const first = await start(other);
  paypal.orders.get(first.orderId)!.approved = true;
  await da.registrations.setStatus(admin, id, "canceled");
  await reconcileOpenPayments(events, provider(), 0, keepMail);
  assert.equal(paypal.orders.get(first.orderId)!.captured, false);
  assert.deepEqual(mails, [[first.paymentId, "closed", undefined]]);
});

test("the spreadsheet's day is the meeting's, in Central time", async () => {
  const { paymentId } = await paid();
  const row = (await da.paymentList.list(admin, EDITION.id)).find((p) => p.id === paymentId)!;
  const evening = new Date("2027-03-02T02:00:00Z");
  assert.equal(paymentCsvRow({ ...row, completedAt: evening })[0], "2027-03-01");
});
