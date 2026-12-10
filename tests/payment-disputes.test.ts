import { test } from "node:test";
import assert from "node:assert/strict";
import { finishCheckout, handlePaymentWebhook } from "../app/lib/payments/checkout.server";
import type { PaymentNoticeKind } from "../app/lib/payments/reconcile.server";
import {
  admin,
  db,
  da,
  EDITION,
  events,
  mentor,
  ORIGIN,
  paymentWorld,
  paypal,
  payment,
  provider,
  register,
  SIGNED,
  start,
} from "./payment-world";

// A dispute or a reversal PayPal reports (CUSTOMER.DISPUTE.CREATED, UPDATED, RESOLVED; PAYMENT.CAPTURE.REVERSED): recorded
// against the payment, flagged, the organizers told once, and the money that went back to the payer written through the
// refund path (docs/payments.md, "Disputes").
paymentWorld();

const mails: Array<[string, PaymentNoticeKind | undefined]> = [];
const receipt = async (paymentId: string, kind?: PaymentNoticeKind) => {
  mails.push([paymentId, kind]);
};
const hook = (event: unknown, headers: Record<string, string> = SIGNED) =>
  handlePaymentWebhook(
    events,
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
const dispute = (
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
const reversal = (captureId: string, value = "45.50", id = `WH-R${++serial}`) => ({
  id,
  event_type: "PAYMENT.CAPTURE.REVERSED",
  resource: {
    id: `REV-${id}`,
    amount: { currency_code: "USD", value },
    links: [{ rel: "up", href: `https://api-m.paypal.com/v2/payments/captures/${captureId}` }],
  },
});

// One registration paid online, its capture id.
async function paid(count = 1) {
  for (let i = 0; i < count; i += 1) await register(mentor);
  const started = await start(mentor);
  assert.equal(await finishCheckout(da, provider(), mentor, started.paymentId, false), "paid");
  return { ...started, captureId: paypal.orders.get(started.orderId)?.captureId ?? "" };
}
const disputeRows = (paymentId: string) =>
  db
    .prepare("SELECT * FROM payment_dispute WHERE payment_id = ?")
    .bind(paymentId)
    .all<Record<string, unknown>>();
const refunds = async (registrationId: string) =>
  (
    await db
      .prepare(
        "SELECT amount_cents FROM registration_entry WHERE registration_id = ? AND kind = 'refund'",
      )
      .bind(registrationId)
      .all<{ amount_cents: number }>()
  ).results.map((row: { amount_cents: number }) => row.amount_cents);

test("a dispute is recorded against the payment, flagged on the list and the registration, and the organizers are told once", async () => {
  mails.length = 0;
  const taken = await paid();
  const event = dispute("CREATED", taken.captureId);
  assert.equal((await hook(event)).status, 204);
  const [row] = (await disputeRows(taken.paymentId)).results;
  assert.equal(row.status, "WAITING_FOR_SELLER_RESPONSE");
  assert.equal(row.reason, "MERCHANDISE_OR_SERVICE_NOT_RECEIVED");
  assert.equal(row.amount_cents, 4550);
  assert.equal(row.kind, "dispute");
  assert.equal(row.resolved_at, null);
  assert.deepEqual(mails, [[taken.paymentId, "dispute_opened"]]);

  const listed = (await da.paymentList.list(admin, EDITION.id)).find(
    (p) => p.id === taken.paymentId,
  );
  assert.equal(listed?.flags.dispute?.open, true);
  assert.equal(listed?.flagged, true);
  const reg = (await da.registrations.listForEdition(admin, EDITION.id)).find(
    (r) => r.paymentRef === taken.captureId,
  );
  assert.equal(reg?.dispute?.open, true);
  assert.equal(reg?.dispute?.kind, "dispute");

  // PayPal sends the same event again, and then an update: still one dispute, and no second mail.
  assert.equal((await hook(event)).status, 204);
  assert.equal(
    (await hook(dispute("UPDATED", taken.captureId, { status: "UNDER_REVIEW" }))).status,
    204,
  );
  assert.equal((await disputeRows(taken.paymentId)).results.length, 1);
  assert.equal((await disputeRows(taken.paymentId)).results[0].status, "UNDER_REVIEW");
  assert.equal(mails.length, 1);
});

test("a dispute lost for the whole payment returns it through the refund path: the registrations are refunded and the organizers told", async () => {
  mails.length = 0;
  const taken = await paid(2);
  await hook(
    dispute("CREATED", taken.captureId, {
      dispute_amount: { currency_code: "USD", value: "91.00" },
    }),
  );
  const resolved = dispute("RESOLVED", taken.captureId, {
    dispute_amount: { currency_code: "USD", value: "91.00" },
    dispute_outcome: {
      outcome_code: "RESOLVED_BUYER_FAVOUR",
      amount_refunded: { currency_code: "USD", value: "91.00" },
    },
  });
  assert.equal((await hook(resolved)).status, 204);
  assert.equal((await payment(taken.paymentId))?.status, "refunded");
  assert.equal((await payment(taken.paymentId))?.refunded_cents, 9100);
  const regs = (await da.registrations.listForEdition(admin, EDITION.id)).filter(
    (r) => r.paymentRef === taken.captureId,
  );
  assert.equal(regs.length, 2);
  for (const reg of regs) {
    assert.equal(reg.paymentStatus, "refunded");
    assert.equal(reg.balanceCents, 0);
    assert.deepEqual(await refunds(reg.id), [4550]);
    assert.equal(reg.dispute?.open, false);
    assert.equal(reg.dispute?.outcome, "RESOLVED_BUYER_FAVOUR");
  }
  const [row] = (await disputeRows(taken.paymentId)).results;
  assert.equal(row.returned_cents, 9100);
  assert.notEqual(row.resolved_at, null);
  assert.deepEqual(
    mails.map(([, kind]) => kind),
    ["dispute_opened", "dispute_resolved"],
  );
  // Delivered again, or an older update arriving late: nothing changes and nobody is told again.
  await hook(resolved);
  await hook(dispute("UPDATED", taken.captureId, { status: "OPEN" }));
  assert.equal((await disputeRows(taken.paymentId)).results[0].status, "RESOLVED");
  assert.equal(mails.length, 2);
  for (const reg of regs) assert.deepEqual(await refunds(reg.id), [4550]);
});

test("a dispute resolved for part of the payment waits for an organizer to say whose it was", async () => {
  const taken = await paid(2);
  await hook(
    dispute("RESOLVED", taken.captureId, {
      dispute_outcome: {
        outcome_code: "RESOLVED_BUYER_FAVOUR",
        amount_refunded: { currency_code: "USD", value: "45.50" },
      },
    }),
  );
  assert.equal((await payment(taken.paymentId))?.status, "completed");
  assert.equal((await payment(taken.paymentId))?.refunded_cents, 4550);
  const listed = (await da.paymentList.list(admin, EDITION.id)).find(
    (p) => p.id === taken.paymentId,
  );
  assert.equal(listed?.flags.unassignedRefundCents, 4550);
  const regs = (await da.registrations.listForEdition(admin, EDITION.id)).filter(
    (r) => r.paymentRef === taken.captureId,
  );
  assert.ok(regs.every((r) => r.refundNotAssignedCents === 4550 && r.paymentStatus === "paid"));
});

test("a dispute won by the seller records its outcome and returns nothing", async () => {
  const taken = await paid();
  await hook(
    dispute("RESOLVED", taken.captureId, {
      dispute_outcome: { outcome_code: "RESOLVED_SELLER_FAVOUR" },
    }),
  );
  const [row] = (await disputeRows(taken.paymentId)).results;
  assert.equal(row.outcome, "RESOLVED_SELLER_FAVOUR");
  assert.equal(row.returned_cents, 0);
  assert.equal((await payment(taken.paymentId))?.status, "completed");
  assert.equal((await payment(taken.paymentId))?.refunded_cents, 0);
});

test("a reversal records the capture as reversed, returns its money once, and a dispute for the same money does not count it twice", async () => {
  mails.length = 0;
  const taken = await paid();
  const event = reversal(taken.captureId);
  assert.equal((await hook(event)).status, 204);
  assert.equal((await payment(taken.paymentId))?.status, "refunded");
  const [row] = (await disputeRows(taken.paymentId)).results;
  assert.equal(row.kind, "reversal");
  assert.equal(row.status, "REVERSED");
  assert.equal(row.returned_cents, 4550);
  assert.deepEqual(mails, [[taken.paymentId, "reversed"]]);
  // The dispute's own outcome for that money arrives too: the larger amount is counted once.
  await hook(
    dispute("RESOLVED", taken.captureId, {
      dispute_outcome: {
        outcome_code: "RESOLVED_BUYER_FAVOUR",
        amount_refunded: { currency_code: "USD", value: "45.50" },
      },
    }),
  );
  assert.equal((await payment(taken.paymentId))?.refunded_cents, 4550);
  // One refund row holds the money, at the larger reported amount, not the two reports added.
  const held = await db
    .prepare("SELECT amount_cents FROM payment_refund WHERE payment_id = ?")
    .bind(taken.paymentId)
    .all<{ amount_cents: number }>();
  assert.deepEqual(held.results, [{ amount_cents: 4550 }]);
  const regs = (await da.registrations.listForEdition(admin, EDITION.id)).filter(
    (r) => r.paymentRef === taken.captureId,
  );
  for (const reg of regs) assert.deepEqual(await refunds(reg.id), [4550]);
  // A repeat of the reversal is one reversal.
  await hook(event);
  assert.equal(mails.length, 2);
  assert.equal(
    (await disputeRows(taken.paymentId)).results.filter(
      (r: { kind: unknown }) => r.kind === "reversal",
    ).length,
    1,
  );
});

test("a reversal that comes as the capture itself is read through its own link", async () => {
  const taken = await paid();
  const event = {
    id: "WH-REV-SELF",
    event_type: "PAYMENT.CAPTURE.REVERSED",
    resource: {
      id: taken.captureId,
      status: "REFUNDED",
      amount: { currency_code: "USD", value: "45.50" },
      links: [
        { rel: "self", href: `https://api-m.paypal.com/v2/payments/captures/${taken.captureId}` },
        { rel: "up", href: `https://api-m.paypal.com/v2/checkout/orders/${taken.orderId}` },
      ],
    },
  };
  assert.equal((await hook(event)).status, 204);
  assert.equal((await payment(taken.paymentId))?.status, "refunded");
  assert.equal((await disputeRows(taken.paymentId)).results[0].kind, "reversal");
});

test("a dispute for a transaction the site has no record of is kept for an admin; one carrying our invoice number is found", async () => {
  mails.length = 0;
  const unknown = dispute("CREATED", "CAP-NOBODY", {}, "WH-D-UNKNOWN");
  assert.equal((await hook(unknown)).status, 204);
  const stored = await db
    .prepare("SELECT * FROM unmatched_payment_event WHERE provider_event_id = 'WH-D-UNKNOWN'")
    .first<Record<string, unknown>>();
  assert.equal(stored?.event_type, "CUSTOMER.DISPUTE.CREATED");
  assert.equal(stored?.resource_id, "PP-D-CAP-NOBODY");
  assert.equal(stored?.amount_cents, 4550);
  assert.equal(mails.length, 0);

  const taken = await paid();
  const byInvoice = dispute("CREATED", "SOME-OTHER-ID", {
    dispute_id: "PP-D-INVOICE",
    disputed_transactions: [
      { seller_transaction_id: "SOME-OTHER-ID", invoice_number: taken.paymentId },
    ],
  });
  assert.equal((await hook(byInvoice)).status, 204);
  const [row] = (await disputeRows(taken.paymentId)).results;
  assert.equal(row.provider_dispute_id, "PP-D-INVOICE");
});

test("a dispute or reversal that does not read as PayPal documents is kept for an admin, not dropped", async () => {
  assert.equal(
    (
      await hook({
        id: "WH-BAD-D",
        event_type: "CUSTOMER.DISPUTE.CREATED",
        resource: { status: "OPEN" },
      })
    ).status,
    204,
  );
  assert.equal(
    (await hook({ id: "WH-BAD-R", event_type: "PAYMENT.CAPTURE.REVERSED", resource: { id: "X" } }))
      .status,
    204,
  );
  const rows = await db
    .prepare(
      "SELECT provider_event_id, summary FROM unmatched_payment_event WHERE provider_event_id IN ('WH-BAD-D','WH-BAD-R')",
    )
    .all<{ summary: string }>();
  assert.equal(rows.results.length, 2);
  assert.ok(rows.results.every((r: { summary: string }) => /could not be read/.test(r.summary)));
});

test("a dispute event PayPal's signature does not cover is refused and records nothing", async () => {
  const taken = await paid();
  paypal.signature = "FAILURE";
  assert.equal((await hook(dispute("CREATED", taken.captureId, {}, "WH-D-FORGED"))).status, 400);
  assert.equal((await disputeRows(taken.paymentId)).results.length, 0);
  assert.equal(
    await db
      .prepare("SELECT 1 FROM unmatched_payment_event WHERE provider_event_id = 'WH-D-FORGED'")
      .first(),
    null,
  );
});
