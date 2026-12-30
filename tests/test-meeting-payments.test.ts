import { test } from "node:test";
import assert from "node:assert/strict";
import type { Actor } from "../app/lib/data-access";
import { MIXED_CART } from "../app/lib/data-access";
import { finishCheckout, startCheckout } from "../app/lib/payments/checkout.server";
import { createTestPayment } from "../app/lib/payments/test-provider.server";
import {
  EDITION,
  ORIGIN,
  admin,
  da,
  db,
  events,
  mentor,
  other,
  paymentWorld,
  paypal,
  provider,
} from "./payment-world";

// Which provider takes a cart's money. A real meeting is always the live PayPal; a test meeting is the pretend Test
// Payment, except for a cart of fees an admin marked Real Payment, which is the live PayPal; a mix is refused.
paymentWorld();

interface Seed {
  edition: { id: string; slug: string; name: string };
  pretendFee: string;
  realFee: string;
}
let seeded: Promise<Seed> | undefined;
const seed = () =>
  (seeded ??= (async () => {
    const made = await da.testMeetings.create(admin);
    const fees = await db
      .prepare(
        "SELECT id, label, real_payment AS real FROM registration_category WHERE edition_id = ?",
      )
      .bind(made.id)
      .all<{ id: string; label: string; real: number }>();
    return {
      edition: { id: made.id, slug: made.slug, name: made.name },
      pretendFee: fees.results.find((fee: { id: string; real: number }) => !fee.real)!.id,
      realFee: fees.results.find((fee: { id: string; real: number }) => fee.real)!.id,
    };
  })());

let person = 0;
const register = (actor: Actor, editionId: string, categoryId: string) =>
  da.registrations.register(actor, editionId, {
    categoryId,
    firstName: "Zed",
    lastName: "Quillfeather",
    email: `rehearsal${++person}@example.com`,
    photoOk: true,
  });

// A test provider that records what it was asked and takes no network.
const spy = () => {
  const real = createTestPayment();
  const asked: string[] = [];
  return {
    asked,
    provider: {
      ...real,
      createCheckout: (...args: Parameters<typeof real.createCheckout>) => {
        asked.push("createCheckout");
        return real.createCheckout(...args);
      },
    },
  };
};

test("a real meeting is always paid through the live PayPal and never reaches the Test Payment", async () => {
  await seed();
  await register(
    other,
    EDITION.id,
    (await db
      .prepare("SELECT id FROM registration_category WHERE edition_id = ?")
      .bind(EDITION.id)
      .first<{ id: string }>())!.id,
  );
  const test = spy();
  const started = await startCheckout(
    da,
    events,
    provider(),
    other,
    EDITION,
    ORIGIN,
    undefined,
    test.provider,
  );
  assert.ok("url" in started);
  assert.deepEqual(test.asked, []);
  assert.equal(paypal.to(/^\/v2\/checkout\/orders$/).length, 1);
  assert.equal(await da.payments.channelFor(other, EDITION.id), "live");
  // With PayPal off, a real meeting does not fall back to the pretend provider.
  const without = await startCheckout(
    da,
    events,
    null,
    other,
    EDITION,
    ORIGIN,
    undefined,
    test.provider,
  );
  assert.ok("error" in without);
  assert.deepEqual(test.asked, []);
  // The data layer itself refuses a real meeting's cart opened by the Test Payment.
  await assert.rejects(
    da.payments.start(other, EDITION.id, async () => ({
      provider: "test",
      orderId: "x",
      approveUrl: ORIGIN,
    })),
    /cannot be taken that way/,
  );
});

test("a test meeting's pretend fee is paid with the Test Payment, with no call to PayPal, and settles like a payment", async () => {
  const { edition, pretendFee, realFee } = await seed();
  const before = paypal.calls.length;
  const fetched: string[] = [];
  let registrationId = "";
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    fetched.push(String(input));
    throw new Error("no network in a pretend payment");
  }) as typeof fetch;
  try {
    registrationId = (await register(mentor, edition.id, pretendFee)).id;
    assert.equal(await da.payments.channelFor(mentor, edition.id), "test");
    // Even with PayPal fully set up, this cart goes to the Test Payment.
    const started = await startCheckout(da, events, provider(), mentor, edition, ORIGIN);
    assert.ok("url" in started, JSON.stringify(started));
    const paymentId = new URL(started.url).searchParams.get("payment")!;
    const row = (await db
      .prepare("SELECT * FROM payment WHERE id = ?")
      .bind(paymentId)
      .first<Record<string, unknown>>())!;
    assert.equal(row.pretend, 1);
    assert.equal(row.is_test, 1);
    const outcome = await finishCheckout(da, provider(), mentor, paymentId, false);
    assert.equal(outcome, "paid");
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(fetched, []);
  assert.equal(paypal.calls.length, before, "PayPal was not called");
  const done = (await db
    .prepare("SELECT status, pretend, is_test FROM payment WHERE edition_id = ?")
    .bind(edition.id)
    .first<Record<string, unknown>>())!;
  assert.deepEqual({ ...done }, { status: "completed", pretend: 1, is_test: 1 });
  const paid = await db
    .prepare("SELECT payment_status FROM registration WHERE edition_id = ?")
    .bind(edition.id)
    .first<{ payment_status: string }>();
  assert.equal(paid?.payment_status, "paid");
  // Paid with pretend money, it cannot move to the Real Payment fee and read as paid for it.
  await assert.rejects(
    da.registrationChanges.change(mentor, registrationId, { categoryId: realFee }),
    /another way/,
  );
});

test("a test meeting reaches PayPal only for a cart of Real Payment fees", async () => {
  const { edition, realFee } = await seed();
  await register(other, edition.id, realFee);
  assert.equal(await da.payments.channelFor(other, edition.id), "live");
  const test = spy();
  paypal.calls.length = 0;
  const started = await startCheckout(
    da,
    events,
    provider(),
    other,
    edition,
    ORIGIN,
    undefined,
    test.provider,
  );
  assert.ok("url" in started, JSON.stringify(started));
  assert.deepEqual(test.asked, []);
  assert.equal(paypal.to(/^\/v2\/checkout\/orders$/).length, 1);
  const row = (await db
    .prepare(
      "SELECT provider, pretend, is_test, amount_cents FROM payment WHERE payer_id = ? AND edition_id = ? ORDER BY created_at DESC",
    )
    .bind(other.userId, edition.id)
    .first<Record<string, unknown>>())!;
  // Real money taken in a test meeting: a PayPal row, marked as test so no real meeting's total counts it.
  assert.deepEqual({ ...row }, { provider: "paypal", pretend: 0, is_test: 1, amount_cents: 100 });
});

test("a cart that mixes a Real Payment fee with a pretend fee is refused and nothing is opened", async () => {
  const { edition, pretendFee, realFee } = await seed();
  await db
    .prepare("UPDATE registration SET status = 'canceled' WHERE edition_id = ?")
    .bind(edition.id)
    .run();
  const actor = { userId: "u-mixed", grants: [] } as Actor;
  await db
    .prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-mixed', 'mixed@example.com', 1, 1)",
    )
    .run();
  await register(actor, edition.id, pretendFee);
  await register(actor, edition.id, realFee);
  await assert.rejects(
    da.payments.channelFor(actor, edition.id),
    (error: Error) => error.message === MIXED_CART,
  );
  const test = spy();
  paypal.calls.length = 0;
  const before = (await db.prepare("SELECT count(*) AS n FROM payment").first<{ n: number }>())!.n;
  const started = await startCheckout(
    da,
    events,
    provider(),
    actor,
    edition,
    ORIGIN,
    undefined,
    test.provider,
  );
  assert.deepEqual(started, { error: MIXED_CART });
  assert.deepEqual(test.asked, []);
  assert.equal(paypal.calls.length, 0);
  assert.equal(
    (await db.prepare("SELECT count(*) AS n FROM payment").first<{ n: number }>())!.n,
    before,
  );
});

test("a pretend registration type with a Real Payment add-on is a mix too, unless the type costs nothing", async () => {
  const { edition, pretendFee } = await seed();
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
  const addon = await da.registrationCategories.create(admin, edition.id, {
    kind: "addon",
    label: "Real dinner",
    amountCents: 100,
    realPayment: true,
  });
  const { id } = await da.registrations.register(mentor, edition.id, {
    categoryId: pretendFee,
    firstName: "Zed",
    lastName: "Quillfeather",
    email: "with-dinner@example.com",
    photoOk: true,
    addons: { [addon.id]: 1 },
  });
  await assert.rejects(da.payments.channelFor(mentor, edition.id), { message: MIXED_CART });
  await db.prepare("UPDATE registration SET total_cents = 100 WHERE id = ?").bind(id).run();
  assert.equal(await da.payments.channelFor(mentor, edition.id), "live");
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
});

test("the Test Payment's refund, dispute and reversal tools work on pretend payments only", async () => {
  const { edition } = await seed();
  const { simulatePayment } = await import("../app/lib/payments/test-events.server");
  const done = (await db
    .prepare("SELECT id FROM payment WHERE edition_id = ? AND pretend = 1 AND status = 'completed'")
    .bind(edition.id)
    .first<{ id: string }>())!;
  assert.ok(done);
  await simulatePayment(da, events, createTestPayment(), admin, edition.id, done.id, "refund");
  // The whole refund, as a real one lands: the payment, the registration and its ledger.
  const after = await db
    .prepare(
      "SELECT p.status, p.refunded_cents AS refunded, p.amount_cents AS amount, r.payment_status AS registration, (SELECT group_concat(kind || ':' || amount_cents) FROM registration_entry e WHERE e.registration_id = r.id) AS ledger FROM payment p JOIN payment_registration pr ON pr.payment_id = p.id JOIN registration r ON r.id = pr.registration_id WHERE p.id = ?",
    )
    .bind(done.id)
    .first<{
      status: string;
      refunded: number;
      amount: number;
      registration: string;
      ledger: string;
    }>();
  assert.equal(after?.status, "refunded");
  assert.equal(after?.refunded, after?.amount);
  assert.equal(after?.registration, "refunded");
  assert.match(String(after?.ledger), /refund:\d+$/);
  // A Real Payment and a real meeting's payment are not simulable: the same payment, made each in turn.
  const refused = /Only a Test Payment in a test meeting can be simulated/;
  const sim = (editionId: string) =>
    simulatePayment(da, events, createTestPayment(), admin, editionId, done.id, "dispute");
  await db.prepare("UPDATE payment SET pretend = 0 WHERE id = ?").bind(done.id).run();
  await assert.rejects(sim(edition.id), refused);
  await db
    .prepare("UPDATE payment SET pretend = 1, edition_id = ? WHERE id = ?")
    .bind(EDITION.id, done.id)
    .run();
  await assert.rejects(sim(EDITION.id), refused);
});
