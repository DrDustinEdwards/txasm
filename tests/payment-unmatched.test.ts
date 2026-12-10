import { test } from "node:test";
import assert from "node:assert/strict";
import { ForbiddenError, NotFoundError, type Actor } from "../app/lib/data-access";
import {
  admin,
  captureCompleted,
  da,
  db,
  EDITION,
  mentor,
  paymentWorld,
  register,
  start,
  webhook,
} from "./payment-world";

// A verified event that matches no payment is stored, once by PayPal's event id, with a summary the site wrote and none of
// the payload; only an admin sees the list and marks one handled (docs/payments.md, "Events that match no payment").
paymentWorld();

const chair: Actor = {
  userId: "u-chair",
  grants: [{ role: "chair", editionId: EDITION.id }],
} as Actor;
const officer: Actor = { userId: "u-off", grants: [], areas: ["registrations"] } as Actor;
const second: Actor = { userId: "u-admin2", grants: [{ role: "admin", editionId: null }] } as Actor;

const stored = (eventId: string) =>
  db
    .prepare("SELECT * FROM unmatched_payment_event WHERE provider_event_id = ?")
    .bind(eventId)
    .all<Record<string, unknown>>();

test("a capture for an order the site does not know is stored once, with a summary and no personal details", async () => {
  const event = captureCompleted("ORDER-NOBODY", "45.50", "CAP-NOBODY", "WH-UNKNOWN-1");
  Object.assign(event.resource, {
    payer: {
      email_address: "secret.payer@example.com",
      name: { given_name: "Zed", surname: "Quillfeather" },
    },
  });
  assert.equal((await webhook(event)).status, 204);
  assert.equal((await webhook(event)).status, 204);
  const rows = (await stored("WH-UNKNOWN-1")).results;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].event_type, "PAYMENT.CAPTURE.COMPLETED");
  assert.equal(rows[0].resource_id, "CAP-NOBODY");
  assert.equal(rows[0].amount_cents, 4550);
  assert.equal(rows[0].handled_at, null);
  assert.match(String(rows[0].summary), /PAYMENT\.CAPTURE\.COMPLETED CAP-NOBODY of \$45\.50/);
  // Nothing of the payload is kept anywhere in the row.
  const everything = JSON.stringify(
    (await db.prepare("SELECT * FROM unmatched_payment_event").all()).results,
  );
  assert.ok(!/secret\.payer|Quillfeather|Zed/.test(everything));
  const columns = (
    await db.prepare("PRAGMA table_info(unmatched_payment_event)").all<{ name: string }>()
  ).results.map((c: { name: string }) => c.name);
  assert.ok(!columns.some((name: string) => /payload|body|payer|email/.test(name)));
});

test("a refund for a capture the site never recorded, and one PayPal does not know either, is stored", async () => {
  const refund = {
    id: "WH-UNKNOWN-2",
    event_type: "PAYMENT.CAPTURE.REFUNDED",
    resource: {
      id: "REF-X",
      amount: { currency_code: "USD", value: "5.00" },
      links: [{ rel: "up", href: "https://api-m.paypal.com/v2/payments/captures/CAP-GHOST" }],
    },
  };
  assert.equal((await webhook(refund)).status, 204);
  const [row] = (await stored("WH-UNKNOWN-2")).results;
  assert.equal(row.amount_cents, 500);
  assert.equal(row.resource_id, "REF-X");
});

test("an approval for an order that is not ours, and an event the site does not act on, are not stored", async () => {
  const before = (
    await db.prepare("SELECT count(*) AS n FROM unmatched_payment_event").first<{ n: number }>()
  )?.n;
  await webhook({
    id: "WH-APPROVED",
    event_type: "CHECKOUT.ORDER.APPROVED",
    resource: { id: "ORDER-ELSE" },
  });
  await webhook({ id: "WH-OTHER", event_type: "BILLING.PLAN.CREATED", resource: { id: "P-1" } });
  assert.equal(
    (await db.prepare("SELECT count(*) AS n FROM unmatched_payment_event").first<{ n: number }>())
      ?.n,
    before,
  );
});

test("only an admin lists the unmatched events or marks one handled, and a second mark keeps the first", async () => {
  const [row] = (await stored("WH-UNKNOWN-1")).results;
  const id = String(row.id);
  for (const who of [chair, officer, mentor]) {
    await assert.rejects(da.paymentList.unmatched(who), ForbiddenError);
    await assert.rejects(da.paymentList.markHandled(who, id), ForbiddenError);
  }
  assert.equal((await stored("WH-UNKNOWN-1")).results[0].handled_at, null);
  const listed = await da.paymentList.unmatched(admin);
  // Unhandled first.
  assert.equal(listed.find((event) => event.id === id)?.handledAt, null);
  await da.paymentList.markHandled(admin, id);
  const handled = (await stored("WH-UNKNOWN-1")).results[0];
  assert.notEqual(handled.handled_at, null);
  assert.equal(handled.handled_by_id, "u-admin");
  await da.paymentList.markHandled(second, id);
  const again = (await stored("WH-UNKNOWN-1")).results[0];
  assert.equal(again.handled_at, handled.handled_at);
  assert.equal(again.handled_by_id, "u-admin");
  await assert.rejects(da.paymentList.markHandled(admin, "no-such-event"), NotFoundError);
  const order = (await da.paymentList.unmatched(admin)).map((event) => event.handledAt === null);
  assert.deepEqual(
    order,
    [...order].sort((a, b) => Number(b) - Number(a)),
  );
});

test("the unmatched event is kept when the capture's order is simply unknown, but a known one is settled, not stored", async () => {
  // Its own payment: the webhook completes it and stores nothing.
  await register(mentor);
  const started = await start(mentor);
  const before = (
    await db.prepare("SELECT count(*) AS n FROM unmatched_payment_event").first<{ n: number }>()
  )?.n;
  await webhook(captureCompleted(started.orderId, "45.50", "CAP-KNOWN", "WH-KNOWN"));
  assert.equal((await stored("WH-KNOWN")).results.length, 0);
  assert.equal(
    (await db.prepare("SELECT count(*) AS n FROM unmatched_payment_event").first<{ n: number }>())
      ?.n,
    before,
  );
});
