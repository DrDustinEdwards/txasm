import { BUYER_FAVOR } from "../app/lib/vocab";
import { test } from "node:test";
import assert from "node:assert/strict";
import { getPaymentEvents } from "../app/lib/data-access";
import { readEvent } from "../app/lib/payments/paypal-events";
import { dispute, hook, mails, paid, reversal } from "./dispute-events";
import { admin, da, db, EDITION, paymentWorld, payment } from "./payment-world";

// Money PayPal gives back to a payer, from a seller's refund, a dispute or a reversal: counted once for each case, never
// above what was captured, finished by a retry, and flagged for an admin where PayPal's figures cannot all be right.
paymentWorld();

let serial = 0;
// A refund the seller made (PAYMENT.CAPTURE.REFUNDED), as Payments v2 describes it: its "up" link is the capture.
const refund = (captureId: string, value: string, extra: Record<string, unknown> = {}) => ({
  id: `WH-F${++serial}`,
  event_type: "PAYMENT.CAPTURE.REFUNDED",
  resource: {
    id: `REF-${serial}`,
    amount: { currency_code: "USD", value },
    links: [{ rel: "up", href: `https://api-m.paypal.com/v2/payments/captures/${captureId}` }],
    ...extra,
  },
});
// A dispute resolved for the payer, with the amount PayPal says went back.
const lost = (captureId: string, value: string | null, disputeId = `PP-D-${captureId}`) =>
  dispute("RESOLVED", captureId, {
    dispute_id: disputeId,
    dispute_outcome: {
      outcome_code: BUYER_FAVOR,
      ...(value ? { amount_refunded: { currency_code: "USD", value } } : {}),
    },
  });

const held = async (paymentId: string) => (await payment(paymentId))?.refunded_cents;
const figures = async (captureId: string) =>
  (
    await db
      .prepare(
        "SELECT * FROM unmatched_payment_event WHERE event_type = 'REFUND_FIGURES' AND resource_id = ?",
      )
      .bind(captureId)
      .all<{ amount_cents: number; summary: string }>()
  ).results;

test("a refund and then a chargeback add up, and the chargeback that overruns the capture is held at the capture", async () => {
  const taken = await paid();
  await hook(refund(taken.captureId, "10.00"));
  await hook(lost(taken.captureId, "20.00"));
  assert.equal(await held(taken.paymentId), 3000);
  assert.deepEqual(await figures(taken.captureId), []);
  // PayPal's two figures cannot both be right (10.00 + 20.00 + 45.50 is more than the 45.50 captured).
  await hook(lost(taken.captureId, "45.50", "PP-D-SECOND"));
  assert.equal(await held(taken.paymentId), 4550);
  const [note] = await figures(taken.captureId);
  assert.equal(note.amount_cents, 7550);
  assert.match(note.summary, /more than the \$45\.50 captured/);
});

test("a chargeback and then a refund add up in either order, and the refund that overruns is held at the capture", async () => {
  const taken = await paid();
  await hook(lost(taken.captureId, "20.00"));
  await hook(refund(taken.captureId, "10.00"));
  assert.equal(await held(taken.paymentId), 3000);
  await hook(refund(taken.captureId, "30.00"));
  assert.equal(await held(taken.paymentId), 4550);
  assert.equal((await figures(taken.captureId)).length, 1);
});

test("a reversal and a dispute with different amounts are two cases, counted together", async () => {
  const taken = await paid();
  await hook(reversal(taken.captureId, "10.00"));
  await hook(lost(taken.captureId, "15.00"));
  assert.equal(await held(taken.paymentId), 2500);
  const rows = await db
    .prepare(
      "SELECT provider_refund_id, amount_cents FROM payment_refund WHERE payment_id = ? ORDER BY 1",
    )
    .bind(taken.paymentId)
    .all<{ provider_refund_id: string; amount_cents: number }>();
  assert.deepEqual(
    rows.results.map((row: { amount_cents: number }) => row.amount_cents),
    [1500, 1000],
  );
});

test("two separate part disputes on one capture both count", async () => {
  const taken = await paid();
  await hook(lost(taken.captureId, "10.00", "PP-D-ONE"));
  await hook(lost(taken.captureId, "15.00", "PP-D-TWO"));
  assert.equal(await held(taken.paymentId), 2500);
  assert.equal((await payment(taken.paymentId))?.status, "completed");
});

test("the refund PayPal sends for a dispute's own money is held at the capture and an admin is told the figures disagree", async () => {
  const taken = await paid();
  await hook(lost(taken.captureId, "45.50"));
  assert.equal((await payment(taken.paymentId))?.status, "refunded");
  await hook(refund(taken.captureId, "45.50"));
  const payments = await db
    .prepare("SELECT refunded_cents FROM payment WHERE id = ?")
    .bind(taken.paymentId)
    .first<{ refunded_cents: number }>();
  assert.ok((payments?.refunded_cents ?? 0) <= 4550);
  assert.equal((await figures(taken.captureId)).length, 1);
});

test("refunded money never exceeds the capture, even when PayPal's running total does", async () => {
  const taken = await paid();
  await hook(
    refund(taken.captureId, "10.00", {
      seller_payable_breakdown: { total_refunded_amount: { currency_code: "USD", value: "99.00" } },
    }),
  );
  assert.equal(await held(taken.paymentId), 4550);
  assert.equal((await payment(taken.paymentId))?.status, "refunded");
  // A refund with no id of its own and no running total cannot be told from its own repeat, so it is not counted.
  const bare = refund(taken.captureId, "5.00");
  assert.equal(
    readEvent({ ...bare, resource: { ...bare.resource, id: undefined } }).event.kind,
    "unreadable",
  );
  assert.equal(readEvent(bare).event.kind, "refunded");
  // A running total with no amount of this refund's own, or in another currency, is not taken for the refund.
  const total = (currency_code: string) => ({
    seller_payable_breakdown: { total_refunded_amount: { currency_code, value: "5.00" } },
  });
  assert.equal(
    readEvent({ ...bare, resource: { ...bare.resource, ...total("USD"), amount: undefined } }).event
      .kind,
    "unreadable",
  );
  assert.equal(
    readEvent({ ...bare, resource: { ...bare.resource, ...total("EUR") } }).event.kind,
    "unreadable",
  );
  assert.equal(
    readEvent({ ...bare, resource: { ...bare.resource, ...total("USD") } }).event.kind,
    "refunded",
  );
});

test("a refund's running total from PayPal and a chargeback add up: the chargeback is not part of that total", async () => {
  const taken = await paid();
  await hook(
    refund(taken.captureId, "10.00", {
      seller_payable_breakdown: { total_refunded_amount: { currency_code: "USD", value: "10.00" } },
    }),
  );
  await hook(lost(taken.captureId, "20.00"));
  assert.equal(await held(taken.paymentId), 3000);
});

test("a dispute's outcome repeated with another amount changes nothing: the first record of a case stands", async () => {
  const taken = await paid();
  await hook(lost(taken.captureId, "10.00"));
  await hook(lost(taken.captureId, "20.00"));
  assert.equal(await held(taken.paymentId), 1000);
});

test("a delivery that fails while the money is written is finished by PayPal's retry, which also tells the organizers once", async () => {
  mails.length = 0;
  const taken = await paid();
  const event = lost(taken.captureId, "20.00");
  const events = getPaymentEvents({ DB: db } as unknown as Env);
  let failed = 0;
  const flaky = {
    ...events,
    refunded: (...args: Parameters<typeof events.refunded>) => {
      failed += 1;
      return failed === 1 ? Promise.reject(new Error("D1 went away")) : events.refunded(...args);
    },
  } as typeof events;
  await assert.rejects(hook(event, undefined, flaky), /D1 went away/);
  assert.equal(await held(taken.paymentId), 0);
  assert.equal((await hook(event, undefined, flaky)).status, 204);
  assert.equal(await held(taken.paymentId), 2000);
  assert.deepEqual(
    mails.map(([, kind]) => kind),
    ["dispute_resolved"],
  );
  // And a third delivery changes nothing.
  await hook(event, undefined, flaky);
  assert.equal(await held(taken.paymentId), 2000);
  assert.equal(mails.length, 1);
});

test("a delivery that fails after the money was written but before the case is recorded is finished by the retry", async () => {
  mails.length = 0;
  const taken = await paid();
  const event = reversal(taken.captureId, "12.00");
  const events = getPaymentEvents({ DB: db } as unknown as Env);
  let failed = 0;
  const flaky = {
    ...events,
    reversal: (...args: Parameters<typeof events.reversal>) => {
      failed += 1;
      return failed === 1 ? Promise.reject(new Error("D1 went away")) : events.reversal(...args);
    },
  } as typeof events;
  await assert.rejects(hook(event, undefined, flaky), /D1 went away/);
  assert.equal(await held(taken.paymentId), 1200);
  assert.equal((await hook(event, undefined, flaky)).status, 204);
  assert.equal(await held(taken.paymentId), 1200);
  assert.deepEqual(
    mails.map(([, kind]) => kind),
    ["reversed"],
  );
});

test("a case decided for the payer with no amount returned is kept for an admin, flags the payment, and a reversal clears nothing", async () => {
  const taken = await paid();
  const event = lost(taken.captureId, null);
  assert.equal((await hook(event)).status, 204);
  assert.equal(await held(taken.paymentId), 0);
  const kept = await db
    .prepare("SELECT summary, handled_at FROM unmatched_payment_event WHERE event_type = ?")
    .bind("CUSTOMER.DISPUTE.RESOLVED")
    .all<{ summary: string; handled_at: number | null }>();
  assert.match(kept.results.at(-1)?.summary ?? "", /no amount returned/);
  const row = (await da.paymentList.list(admin, EDITION.id)).find((r) => r.id === taken.paymentId);
  assert.equal(row?.flags.unreported, true);
  assert.equal(row?.flagged, true);
  // A reversal arrives for the same payment: the flag stays until an organizer handles the case.
  await hook(reversal(taken.captureId, "45.50"));
  const later = (await da.paymentList.list(admin, EDITION.id)).find(
    (r) => r.id === taken.paymentId,
  );
  assert.equal(later?.flags.unreported, true);
  await da.paymentList.handleDispute(admin, later?.flags.dispute?.id ?? "");
  const cleared = (await da.paymentList.list(admin, EDITION.id)).find(
    (r) => r.id === taken.paymentId,
  );
  assert.equal(cleared?.flags.unreported, false);
  assert.equal(cleared?.flagged, false);
});

test("an event in another currency than its payment is kept for an admin and applies nothing", async () => {
  const taken = await paid();
  const foreign = dispute("RESOLVED", taken.captureId, {
    dispute_amount: { currency_code: "EUR", value: "45.50" },
    dispute_outcome: {
      outcome_code: BUYER_FAVOR,
      amount_refunded: { currency_code: "EUR", value: "20.00" },
    },
  });
  assert.equal((await hook(foreign)).status, 204);
  assert.equal(await held(taken.paymentId), 0);
  const odd = reversal(taken.captureId, "10.00");
  odd.resource.amount.currency_code = "EUR";
  await hook(odd);
  assert.equal(await held(taken.paymentId), 0);
  const refundEur = refund(taken.captureId, "5.00");
  refundEur.resource.amount.currency_code = "EUR";
  await hook(refundEur);
  assert.equal(await held(taken.paymentId), 0);
  const kept = await db
    .prepare("SELECT summary FROM unmatched_payment_event WHERE summary LIKE '%another currency%'")
    .all<{ summary: string }>();
  assert.equal(kept.results.length, 3);
  assert.equal(
    (
      await db
        .prepare("SELECT COUNT(*) AS n FROM payment_dispute WHERE payment_id = ?")
        .bind(taken.paymentId)
        .first<{ n: number }>()
    )?.n,
    0,
  );
});

test("a whole refund cut off before the memberships followed is finished by its repeat", async () => {
  const taken = await paid();
  const members = async () =>
    (await db.prepare("SELECT count(*) AS n FROM membership").first<{ n: number }>())?.n;
  const before = await members();
  assert.ok(before && before > 0);
  await db.prepare("CREATE TABLE membership_kept AS SELECT * FROM membership").run();
  const event = refund(taken.captureId, "45.50");
  await hook(event);
  assert.equal((await payment(taken.paymentId))?.status, "refunded");
  assert.equal(await members(), before - 1);
  // As the first delivery would have left it, had it stopped after the money was written.
  await db.prepare("DELETE FROM membership").run();
  await db.prepare("INSERT INTO membership SELECT * FROM membership_kept").run();
  await hook(event);
  assert.equal(await members(), before - 1);
  await db.prepare("DROP TABLE membership_kept").run();
});

test("a case first resolved with no amount takes the amount a later delivery gives", async () => {
  const taken = await paid();
  await hook(lost(taken.captureId, null));
  await hook(lost(taken.captureId, "10.00"));
  const row = (await da.paymentList.list(admin, EDITION.id)).find((r) => r.id === taken.paymentId);
  assert.equal(row?.flags.unreported, false);
  assert.equal(row?.flags.dispute?.returnedCents, 1000);
});
