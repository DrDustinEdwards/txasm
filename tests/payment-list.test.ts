import { test } from "node:test";
import assert from "node:assert/strict";
import { finishCheckout, fillMissingFees } from "../app/lib/payments/checkout.server";
import { ForbiddenError, type Actor } from "../app/lib/data-access";
import { flagLines, paymentCsvRow, paymentTotals } from "../app/lib/payment-list-view";
import {
  admin,
  captureCompleted,
  da,
  db,
  EDITION,
  events,
  mentor,
  other,
  paymentWorld,
  paypal,
  payment,
  provider,
  register,
  start,
  webhook,
} from "./payment-world";

// The treasurer's payments list: what PayPal took and kept stored with each payment, the list and its totals, the flags,
// and who may open it (docs/payments.md, "The payments list").
paymentWorld();

const chair: Actor = {
  userId: "u-chair",
  grants: [{ role: "chair", editionId: EDITION.id }],
} as Actor;
const otherChair: Actor = {
  userId: "u-chair2",
  grants: [{ role: "chair", editionId: "ed-else" }],
} as Actor;
const officer: Actor = { userId: "u-off", grants: [], areas: ["registrations"] } as Actor;
const peopleOfficer: Actor = { userId: "u-off2", grants: [], areas: ["people"] } as Actor;

// One payer pays for one registration, PayPal reporting its fee: the payment as the return records it.
async function takeWithFee(fee = "1.88", net = "43.62") {
  const registered = await register(mentor);
  const started = await start(mentor);
  const held = paypal.orders.get(started.orderId);
  assert.ok(held);
  if (fee) Object.assign(held, { fee, net });
  assert.equal(await finishCheckout(da, provider(), mentor, started.paymentId, false), "paid");
  return { ...started, registered };
}

const listed = async (id: string) =>
  (await da.paymentList.list(admin, EDITION.id)).find((row) => row.id === id);

test("a capture's fee and net are stored with the payment, at the return and at the webhook", async () => {
  const viaReturn = await takeWithFee();
  const row = await payment(viaReturn.paymentId);
  assert.equal(row?.fee_cents, 188);
  assert.equal(row?.net_cents, 4362);

  // The webhook carries the same breakdown on the capture resource (PayPal's sample for PAYMENT.CAPTURE.COMPLETED).
  await register(mentor);
  const viaHook = await start(mentor);
  const event = captureCompleted(viaHook.orderId, "45.50", "CAP-FEE", "WH-FEE");
  Object.assign(event.resource, {
    seller_receivable_breakdown: {
      gross_amount: { currency_code: "USD", value: "45.50" },
      paypal_fee: { currency_code: "USD", value: "1.99" },
      net_amount: { currency_code: "USD", value: "43.51" },
    },
  });
  assert.equal((await webhook(event)).status, 204);
  const hooked = await payment(viaHook.paymentId);
  assert.equal(hooked?.status, "completed");
  assert.equal(hooked?.fee_cents, 199);
  assert.equal(hooked?.net_cents, 4351);
});

test("a capture that reports no fee is still recorded, with no fee kept", async () => {
  const taken = await takeWithFee("", "");
  const row = await payment(taken.paymentId);
  assert.equal(row?.status, "completed");
  assert.equal(row?.fee_cents, null);
  assert.equal((await listed(taken.paymentId))?.feeCents, null);
});

test("a payment from before fees were kept shows a dash until the scheduled check fills it, once a day at most", async () => {
  const taken = await takeWithFee("");
  const day = 86_400_000;
  await db
    .prepare("UPDATE payment SET updated_at = ? WHERE id = ?")
    .bind(Date.now() - 2 * day, taken.paymentId)
    .run();
  // PayPal gives no fee yet: the payment is asked about once and left alone for a day.
  paypal.calls.length = 0;
  assert.equal(await fillMissingFees(events, provider()), 0);
  assert.equal(paypal.to(/\/v2\/checkout\/orders\//).length, 1);
  assert.equal(await fillMissingFees(events, provider()), 0);
  assert.equal(paypal.to(/\/v2\/checkout\/orders\//).length, 1);
  // A day later PayPal has it, and the payment takes it.
  await db
    .prepare("UPDATE payment SET updated_at = ? WHERE id = ?")
    .bind(Date.now() - 2 * day, taken.paymentId)
    .run();
  Object.assign(paypal.orders.get(taken.orderId) ?? {}, { fee: "1.88", net: "43.62" });
  assert.equal(await fillMissingFees(events, provider()), 1);
  const row = await payment(taken.paymentId);
  assert.equal(row?.fee_cents, 188);
  assert.equal(row?.net_cents, 4362);
  // Filled once: later runs do not ask about it.
  paypal.calls.length = 0;
  await fillMissingFees(events, provider());
  assert.equal(paypal.to(/\/v2\/checkout\/orders\//).length, 0);
});

test("the list shows payer, what each payment covered, gross, fee, net and refunded, with totals", async () => {
  const first = await takeWithFee("1.88", "43.62");
  const second = await takeWithFee("1.88", "43.62");
  // A part refund of the second, reported by PayPal.
  const captureId = paypal.orders.get(second.orderId)?.captureId;
  await webhook({
    id: "WH-PART",
    event_type: "PAYMENT.CAPTURE.REFUNDED",
    resource: {
      id: "REF-PART",
      amount: { currency_code: "USD", value: "10.00" },
      links: [{ rel: "up", href: `https://api-m.paypal.com/v2/payments/captures/${captureId}` }],
    },
  });
  const rows = await da.paymentList.list(admin, EDITION.id);
  const a = rows.find((row) => row.id === first.paymentId);
  const b = rows.find((row) => row.id === second.paymentId);
  assert.ok(a && b);
  assert.deepEqual(a.covers, ["Quillfeather, Zed (Student)"]);
  assert.equal(a.payerEmail, "mentor@example.com");
  assert.equal(a.grossCents, 4550);
  assert.equal(a.feeCents, 188);
  assert.equal(a.netCents, 4362);
  assert.equal(a.refundedTotalCents, 0);
  assert.equal(a.captureId, paypal.orders.get(first.orderId)?.captureId);
  assert.equal(b.refundedTotalCents, 1000);
  assert.equal(b.flags.unassignedRefundCents, 1000);
  assert.deepEqual(flagLines(b), ["Refund received, not assigned: $10.00"]);
  // Totals over just these two.
  const totals = paymentTotals([a, b]);
  assert.deepEqual(totals, {
    grossCents: 9100,
    feeCents: 376,
    netCents: 8724,
    refundedCents: 1000,
    withoutFee: 0,
  });
  // The spreadsheet row is the same columns.
  assert.deepEqual(paymentCsvRow(a).slice(4, 9), ["USD", "45.50", "1.88", "43.62", "0.00"]);
});

test("a payment with no fee on file is counted in the totals note, not summed as zero silently", async () => {
  const bare = await takeWithFee("");
  const row = await listed(bare.paymentId);
  assert.ok(row);
  assert.equal(paymentTotals([row]).withoutFee, 1);
  assert.equal(paymentCsvRow(row)[6], "");
});

test("a payer's name that opens like a formula is not left as one in the spreadsheet row", async () => {
  const taken = await takeWithFee();
  await db
    .prepare("UPDATE user SET name = '=HYPERLINK(\"http://evil.example\")' WHERE id = 'u-mentor'")
    .run();
  const row = await listed(taken.paymentId);
  assert.ok(row);
  const { toCsv } = await import("@dustinedwards/site-runtime/csv");
  const text = toCsv(["Paid on", "Payer"], [paymentCsvRow(row).slice(0, 2)]);
  assert.match(text, /'=HYPERLINK/);
  await db.prepare("UPDATE user SET name = NULL WHERE id = 'u-mentor'").run();
});

test("flags: an amount that differs, a registration canceled meanwhile, a second payment and a payment by hand first", async () => {
  // Amount differs.
  await register(mentor);
  const differs = await start(mentor);
  await webhook(captureCompleted(differs.orderId, "10.00", "CAP-DIFF", "WH-DIFF"));
  assert.equal((await listed(differs.paymentId))?.flags.mismatch, true);
  assert.equal((await listed(differs.paymentId))?.grossCents, 1000);

  // Registration canceled while the payment was in flight.
  const canceled = await register(other);
  const orphaned = await start(other);
  await da.registrations.setStatus(admin, canceled.id, "canceled");
  await webhook(captureCompleted(orphaned.orderId, "45.50", "CAP-ORPH", "WH-ORPH"));
  const orphan = await listed(orphaned.paymentId);
  assert.equal(orphan?.flags.orphan, true);
  assert.deepEqual(flagLines(orphan as never), ["Paid, registration canceled: refund due"]);

  // Paid by an organizer's own record while the checkout was open.
  const byHand = await register(admin);
  const late = await start(admin);
  await da.registrations.markPaid(admin, byHand.id, { method: "check", ref: "1043" });
  await webhook(captureCompleted(late.orderId, "45.50", "CAP-LATE", "WH-LATE"));
  const twice = await listed(late.paymentId);
  assert.equal(twice?.flags.duplicate, true);
  assert.deepEqual(flagLines(twice as never), ["Paid twice: refund due"]);
});

test("attempts that took nothing are on the list but are not money taken", async () => {
  await register(other);
  const open = await start(other);
  const row = await listed(open.paymentId);
  assert.equal(row?.status, "created");
  assert.equal(row?.taken, false);
  assert.equal(row?.grossCents, null);
});

test("the list opens for the meeting's chairs, officers with Registrations and Payments, and admins, and for no one else", async () => {
  for (const who of [admin, chair, officer]) {
    assert.ok(Array.isArray(await da.paymentList.list(who, EDITION.id)));
  }
  for (const who of [otherChair, peopleOfficer, mentor]) {
    await assert.rejects(da.paymentList.list(who, EDITION.id), ForbiddenError);
  }
});
