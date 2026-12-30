import { BUYER_FAVOR, SELLER_FAVOR } from "../app/lib/vocab";
import { test } from "node:test";
import assert from "node:assert/strict";
import { admin, db, da, EDITION, paymentWorld, paypal, payment } from "./payment-world";
import { disputeRows, dispute, hook, mails, paid, refunds, reversal } from "./dispute-events";

// A dispute or a reversal PayPal reports (CUSTOMER.DISPUTE.CREATED, UPDATED, RESOLVED; PAYMENT.CAPTURE.REVERSED): recorded
// against the payment, flagged, the organizers told once, and the money that went back to the payer written through the
// refund path (docs/payments.md, "Disputes").
paymentWorld();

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
  assert.deepEqual(mails, [[taken.paymentId, "dispute_opened", `PP-D-${taken.captureId}`]]);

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
      outcome_code: BUYER_FAVOR,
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
    assert.equal(reg.dispute?.outcome, BUYER_FAVOR);
  }
  const [row] = (await disputeRows(taken.paymentId)).results;
  assert.equal(row.returned_cents, 9100);
  assert.notEqual(row.resolved_at, null);
  assert.deepEqual(
    mails.map(([, kind]) => kind),
    ["dispute_opened", "dispute_resolved"],
  );
  // Each notice names the case that triggered it, so a payment with several describes the right one.
  assert.deepEqual(
    mails.map(([, , caseId]) => caseId),
    [`PP-D-${taken.captureId}`, `PP-D-${taken.captureId}`],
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
        outcome_code: BUYER_FAVOR,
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
      dispute_outcome: { outcome_code: SELLER_FAVOR },
    }),
  );
  const [row] = (await disputeRows(taken.paymentId)).results;
  assert.equal(row.outcome, SELLER_FAVOR);
  assert.equal(row.returned_cents, 0);
  assert.equal((await payment(taken.paymentId))?.status, "completed");
  assert.equal((await payment(taken.paymentId))?.refunded_cents, 0);
});

test("a reversal records the capture as reversed and returns its money once, however often it is delivered", async () => {
  mails.length = 0;
  const taken = await paid();
  const event = reversal(taken.captureId);
  assert.equal((await hook(event)).status, 204);
  assert.equal((await payment(taken.paymentId))?.status, "refunded");
  const [row] = (await disputeRows(taken.paymentId)).results;
  assert.equal(row.kind, "reversal");
  assert.equal(row.status, "REVERSED");
  assert.equal(row.returned_cents, 4550);
  assert.deepEqual(mails, [[taken.paymentId, "reversed", `reversal:REV-${event.id}`]]);
  const regs = (await da.registrations.listForEdition(admin, EDITION.id)).filter(
    (r) => r.paymentRef === taken.captureId,
  );
  for (const reg of regs) assert.deepEqual(await refunds(reg.id), [4550]);
  // A repeat of the reversal is one reversal, one refund row and one mail.
  await hook(event);
  assert.equal(mails.length, 1);
  assert.equal(
    (await disputeRows(taken.paymentId)).results.filter((r) => r.kind === "reversal").length,
    1,
  );
  const held = await db
    .prepare("SELECT provider_refund_id, amount_cents FROM payment_refund WHERE payment_id = ?")
    .bind(taken.paymentId)
    .all<{ provider_refund_id: string; amount_cents: number }>();
  assert.deepEqual(held.results, [
    { provider_refund_id: `reversal:REV-${event.id}`, amount_cents: 4550 },
  ]);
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

test("an older dispute update delivered late does not put the case back", async () => {
  const taken = await paid();
  const at = (update_time: string, status: string) => ({ update_time, status });
  await hook(dispute("CREATED", taken.captureId, at("2027-02-01T10:00:00.000Z", "OPEN")));
  await hook(dispute("UPDATED", taken.captureId, at("2027-02-03T10:00:00.000Z", "UNDER_REVIEW")));
  const late = dispute("UPDATED", taken.captureId, {
    ...at("2027-02-02T10:00:00.000Z", "WAITING_FOR_SELLER_RESPONSE"),
    seller_response_due_date: "2027-02-09T00:00:00.000Z",
  });
  assert.equal((await hook(late)).status, 204);
  const row = async () => (await disputeRows(taken.paymentId)).results[0];
  assert.equal((await row()).status, "UNDER_REVIEW");
  assert.equal((await row()).respond_by, Date.parse("2027-03-01T00:00:00.000Z"));
  await hook(dispute("UPDATED", taken.captureId, at("2027-02-04T10:00:00.000Z", "OPEN")));
  assert.equal((await row()).status, "OPEN");
  // With no update_time, the time PayPal made the event stands in, so its clock is still the one compared.
  await hook({
    ...dispute("UPDATED", taken.captureId, { status: "UNDER_REVIEW" }),
    create_time: "2027-02-03T11:00:00.000Z",
  });
  assert.equal((await row()).status, "OPEN");
  // The resolution counts whatever time it names.
  await hook(dispute("RESOLVED", taken.captureId, { update_time: "2027-02-01T09:00:00.000Z" }));
  assert.equal((await row()).status, "RESOLVED");
});
