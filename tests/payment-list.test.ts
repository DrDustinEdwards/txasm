import { SELLER_FAVOR } from "../app/lib/vocab";
import { test } from "node:test";
import assert from "node:assert/strict";
import { finishCheckout, fillMissingFees } from "../app/lib/payments/checkout.server";
import { ForbiddenError, type Actor } from "../app/lib/data-access";
import {
  flagLines,
  PAYMENT_CSV_HEADER,
  paymentCsvRow,
  paymentTotals,
  paymentStatusLabel,
} from "../app/lib/payment-list-view";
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
  providerWith,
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
  assert.equal((await fillMissingFees(events, provider())).filled, 0);
  assert.equal(paypal.to(/\/v2\/payments\/captures\//).length, 1);
  assert.equal((await fillMissingFees(events, provider())).filled, 0);
  assert.equal(paypal.to(/\/v2\/payments\/captures\//).length, 1);
  // A day later PayPal has it, and the payment takes it.
  await db
    .prepare("UPDATE payment SET updated_at = ? WHERE id = ?")
    .bind(Date.now() - 2 * day, taken.paymentId)
    .run();
  Object.assign(paypal.orders.get(taken.orderId) ?? {}, { fee: "1.88", net: "43.62" });
  assert.equal((await fillMissingFees(events, provider())).filled, 1);
  const row = await payment(taken.paymentId);
  assert.equal(row?.fee_cents, 188);
  assert.equal(row?.net_cents, 4362);
  // Filled once: later runs do not ask about it.
  paypal.calls.length = 0;
  await fillMissingFees(events, provider());
  assert.equal(paypal.to(/\/v2\/payments\/captures\//).length, 0);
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
  assert.deepEqual(totals, [
    {
      currency: "usd",
      pretend: false,
      payments: 2,
      grossCents: 9100,
      feeCents: 376,
      netCents: 8724,
      refundedCents: 1000,
      withoutFee: 0,
    },
  ]);
  // The spreadsheet row is the same columns.
  assert.deepEqual(paymentCsvRow(a).slice(4, 9), ["USD", "45.50", "1.88", "43.62", "0.00"]);
  assert.equal(paymentCsvRow(a).length, PAYMENT_CSV_HEADER.length);
  // A test meeting's pretend payment is summed apart from real money, and the spreadsheet says which it is.
  const apart = paymentTotals([a, { ...b, pretend: true }]);
  assert.deepEqual(
    apart.map((own) => [own.pretend, own.grossCents]),
    [
      [false, 4550],
      [true, 4550],
    ],
  );
  assert.deepEqual(
    [paymentCsvRow(a).at(-1), paymentCsvRow({ ...b, pretend: true }).at(-1)],
    ["", "Yes"],
  );
});

test("a payment with no fee on file is counted in the totals note, not summed as zero silently", async () => {
  const bare = await takeWithFee("");
  const row = await listed(bare.paymentId);
  assert.ok(row);
  assert.equal(paymentTotals([row])[0]?.withoutFee, 1);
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

const oldEnough = (paymentId: string, at: number) =>
  db.prepare("UPDATE payment SET updated_at = ? WHERE id = ?").bind(at, paymentId).run();

test("the scheduled check also fills the fee of a payment that was refunded before fees were kept", async () => {
  const taken = await takeWithFee("");
  await db
    .prepare("UPDATE payment SET status = 'refunded' WHERE id = ?")
    .bind(taken.paymentId)
    .run();
  await oldEnough(taken.paymentId, 1);
  Object.assign(paypal.orders.get(taken.orderId) ?? {}, {
    fee: "1.88",
    net: "43.62",
    captureStatus: "REFUNDED",
  });
  assert.equal((await fillMissingFees(events, provider())).filled, 1);
  const row = await payment(taken.paymentId);
  assert.equal(row?.fee_cents, 188);
  assert.equal(row?.net_cents, 4362);
});

test("filling fees works inside its own time: past the budget it asks about no more captures", async () => {
  const first = await takeWithFee("");
  const second = await takeWithFee("");
  await oldEnough(first.paymentId, 1);
  await oldEnough(second.paymentId, 2);
  paypal.calls.length = 0;
  // A clock that moves 8 seconds each time it is read, against a 15 second budget.
  let clock = 0;
  const result = await fillMissingFees(events, provider(), {
    now: () => (clock += 8_000),
  });
  assert.equal(result.stopped, "time");
  assert.equal(paypal.to(/\/v2\/payments\/captures\//).length, 1);
});

test("filling fees stops at the first provider failure, whatever it was, and keeps what it filled", async () => {
  const first = await takeWithFee("");
  const second = await takeWithFee("");
  await oldEnough(first.paymentId, 1);
  await oldEnough(second.paymentId, 2);
  paypal.calls.length = 0;
  const result = await fillMissingFees(
    events,
    providerWith(
      (path) => path.startsWith("/v2/payments/captures/") && new TypeError("fetch failed"),
    ),
  );
  assert.equal(result.stopped, "provider");
  assert.equal(result.filled, 0);
  // The failed one was not marked asked, and the second was not tried.
  assert.equal(paypal.to(/\/v2\/payments\/captures\//).length, 0);
});

test("a resolved dispute leaves Needs Attention once an organizer of the meeting marks it handled", async () => {
  const taken = await takeWithFee();
  const resolved = (id: string, at: number) =>
    db
      .prepare(
        `INSERT INTO payment_dispute (id, payment_id, edition_id, kind, provider_dispute_id, status, outcome, amount_cents, currency, returned_cents, resolved_at, created_at, updated_at) VALUES (?, ?, ?, 'dispute', ?, 'RESOLVED', '${SELLER_FAVOR}', 4550, 'usd', 0, ?, ?, ?)`,
      )
      .bind(id, taken.paymentId, EDITION.id, `PP-${id}`, at, at, at);
  const open = db
    .prepare(
      "INSERT INTO payment_dispute (id, payment_id, edition_id, kind, provider_dispute_id, status, amount_cents, currency, returned_cents, created_at, updated_at) VALUES ('dh-open', ?, ?, 'dispute', 'PP-dh-open', 'OPEN', 4550, 'usd', 0, 9, 9)",
    )
    .bind(taken.paymentId, EDITION.id);
  await db.batch([resolved("dh-1", 1), resolved("dh-2", 2)]);
  const before = await listed(taken.paymentId);
  assert.equal(before?.flagged, true);
  assert.equal(before?.flags.dispute?.attention, true);
  // Strangers and the wrong meeting's chair cannot; an open case cannot be marked.
  const caseId = before?.flags.dispute?.id ?? "";
  await assert.rejects(da.paymentList.handleDispute(mentor, caseId), ForbiddenError);
  await assert.rejects(da.paymentList.handleDispute(otherChair, caseId), ForbiddenError);
  await open.run();
  await assert.rejects(da.paymentList.handleDispute(chair, "dh-open"), /answered in PayPal/);
  // With an open case shown on the row, the button still posts a resolved one that waits.
  const both = await listed(taken.paymentId);
  assert.equal(both?.flags.dispute?.id, "dh-open");
  assert.match(both?.flags.waitingCaseId ?? "", /^dh-[12]$/);
  await db.prepare("DELETE FROM payment_dispute WHERE id = 'dh-open'").run();
  await da.paymentList.handleDispute(chair, caseId);
  const after = await listed(taken.paymentId);
  assert.equal(after?.flagged, false);
  assert.equal(after?.flags.dispute?.handled, true);
  assert.equal(after?.flags.waitingCaseId, null);
  assert.deepEqual(flagLines(after as never), []);
  // The registrations list shows no dispute pill for it either.
  const regs = await da.registrations.listForEdition(admin, EDITION.id);
  assert.equal(regs.find((r) => r.id === taken.registered.id)?.dispute, null);
  // A later case brings it back.
  await db.batch([resolved("dh-3", 3)]);
  assert.equal((await listed(taken.paymentId))?.flagged, true);
});

test("totals are kept apart for each currency, and the fee and net columns say they are capture-time figures", async () => {
  const taken = await takeWithFee();
  const row = await listed(taken.paymentId);
  assert.ok(row);
  const euro = { ...row, currency: "eur", grossCents: 1000, feeCents: 50, netCents: 950 };
  const totals = paymentTotals([row, euro]);
  assert.deepEqual(
    totals.map((t) => [t.currency, t.grossCents, t.feeCents]),
    [
      ["eur", 1000, 50],
      ["usd", 4550, 188],
    ],
  );
  assert.deepEqual(PAYMENT_CSV_HEADER.slice(5, 9), [
    "Gross captured",
    "PayPal fee at capture",
    "Net at capture",
    "Refunded",
  ]);
});

test("a check recorded by hand is listed as a payment, and leaves the list when it is marked not paid", async () => {
  const registered = await register(other);
  await da.registrations.markPaid(admin, registered.id, { method: "check", ref: "2207" });
  const row = await listed(`hand-${registered.id}`);
  assert.ok(row);
  assert.equal(row.byHand, "check");
  assert.equal(paymentStatusLabel(row), "Check");
  assert.deepEqual(
    [row.grossCents, row.feeCents, row.netCents, row.refundedTotalCents, row.captureId],
    [4550, 0, 4550, 0, "2207"],
  );
  assert.equal(row.taken, true);
  assert.equal(row.flagged, false);
  assert.deepEqual(row.covers, ["Quillfeather, Zed (Student)"]);
  // A payment taken online names no way it was recorded by hand.
  const online = await takeWithFee();
  assert.equal((await listed(online.paymentId))?.byHand, null);
  await da.registrations.setPayment(admin, registered.id, "refunded");
  assert.equal((await listed(`hand-${registered.id}`))?.refundedTotalCents, 4550);
  const mistaken = await register(admin);
  await da.registrations.markPaid(admin, mistaken.id, { method: "other" });
  await da.registrations.setPayment(admin, mistaken.id, "unpaid");
  assert.equal(await listed(`hand-${mistaken.id}`), undefined);
});

test("two payments recorded by hand on one registration are two rows, each with its own way and number", async () => {
  const registered = await register(admin);
  await da.registrations.markPaid(admin, registered.id, { method: "check", ref: "301" });
  const more = await da.registrationCategories.create(admin, EDITION.id, {
    kind: "attendance",
    label: "Dearer",
    amountCents: 6000,
  });
  await da.registrationChanges.change(admin, registered.id, { categoryId: more.id, addons: {} });
  await da.registrations.markPaid(admin, registered.id, { method: "invoice", ref: "302" });
  const rows = [await listed(`hand-${registered.id}`), await listed(`hand-${registered.id}-2`)];
  assert.deepEqual(
    rows.map((row) => [row?.byHand, row?.captureId, row?.grossCents]),
    [
      ["check", "301", 4550],
      ["invoice", "302", 1450],
    ],
  );
});
