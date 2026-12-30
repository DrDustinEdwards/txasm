import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  AlreadyExistsError,
  getPaymentEvents,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import { openTestData } from "./d1";
import { actingBefore } from "./racing-db";

// Money is never invisible: a payment taken behind an unpaid, canceled or re-activated registration marks it paid or
// flags it for the organizer, a new checkout waits while one stands, an amount that differs is recorded and shown, and a
// hand edit never leaves the payment record at odds with the registration. No PayPal is called: a checkout is opened
// with a stub and the provider's capture is the data-access call the webhook makes.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let events: ReturnType<typeof getPaymentEvents>;
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const mentor: Actor = { userId: "u-mentor", grants: [] } as Actor;
const ED = "ed-open";
let fee = "";
let dear = "";
let serial = 0;

const register = (actor: Actor, email = `attendee${++serial}@example.com`) =>
  da.registrations.register(actor, ED, {
    categoryId: fee,
    firstName: "Zed",
    lastName: "Quillfeather",
    email,
    photoOk: true,
  });
const open = (orderId: string) => async () => ({
  provider: "paypal" as const,
  orderId,
  approveUrl: `https://pay.example/${orderId}`,
});
const capture = (orderId: string, amountCents = 4550) =>
  events.completed("paypal", orderId, {
    captureId: `CAP-${orderId}`,
    amountCents,
    currency: "usd",
  });
const row = (id: string) =>
  db.prepare("SELECT * FROM registration WHERE id = ?").bind(id).first<Record<string, unknown>>();
const listed = async (id: string) =>
  (await da.registrations.listForEdition(admin, ED)).find((r) => r.id === id);

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  events = getPaymentEvents({ DB: db } as unknown as Env);
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 1, 1), ('u-mentor', 'mentor@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-open', 'spring-2027', 'Sample meeting', 'spring', 2027, 'registration_open', 1, 1)",
    ),
  ]);
  fee = (
    await da.registrationCategories.create(admin, ED, {
      kind: "attendance",
      label: "Student",
      amountCents: 4550,
    })
  ).id;
  dear = (
    await da.registrationCategories.create(admin, ED, {
      kind: "attendance",
      label: "Professor",
      amountCents: 9000,
    })
  ).id;
});

beforeEach(async () => {
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
});

after(() => mf.dispose());

test("a payment that completes after a cancel is not lost: a retake is refused, a restore marks it paid, no second checkout", async () => {
  const email = "retake@example.com";
  const { id } = await register(mentor, email);
  await da.payments.start(mentor, ED, open("O-RETAKE"));
  await da.registrations.setStatus(admin, id, "canceled");
  assert.equal((await capture("O-RETAKE")).outcome, "orphan");

  // The registrant registers the same address again: refused, the row and the payment stay as they are.
  await assert.rejects(
    register(mentor, email),
    (error) => error instanceof AlreadyExistsError && /paid and then canceled/.test(error.message),
  );
  assert.equal((await row(id))?.status, "canceled");

  // An organizer restores it: the payment covers it, so it comes back paid and the payer is not asked again.
  await da.registrations.setStatus(admin, id, "active");
  const back = await row(id);
  assert.equal(back?.status, "active");
  assert.equal(back?.payment_status, "paid");
  assert.equal(back?.payment_method, "paypal");
  assert.equal(back?.payment_ref, "CAP-O-RETAKE");
  await assert.rejects(da.payments.start(mentor, ED, open("O-AGAIN")), /nothing to pay/i);
});

test("a restored registration a payment covered while it was canceled is credited with it, and a change owes only the difference", async () => {
  const { id } = await register(mentor);
  await da.payments.start(mentor, ED, open("O-SHORT"));
  await da.registrations.setStatus(admin, id, "canceled");
  await capture("O-SHORT");
  // The money is on its ledger even though it was canceled, so the whole of it shows as owed back.
  assert.equal((await listed(id))?.refundOwedCents, 4550);
  await da.registrations.setStatus(admin, id, "active");
  assert.equal((await row(id))?.payment_status, "paid");
  assert.equal((await listed(id))?.refundOwedCents, 0);
  // The price goes up the way the app does it, so the ledger and its cached balance agree.
  await da.registrationChanges.change(mentor, id, { categoryId: dear, addons: {} });
  const sum = await db
    .prepare("SELECT sum(amount_cents) AS n FROM registration_entry WHERE registration_id = ?")
    .bind(id)
    .first<{ n: number }>();
  assert.equal((await row(id))?.balance_cents, 4450);
  assert.equal(sum?.n, 4450);
  // Paying asks for the difference only, never the whole price again.
  const started = await da.payments.start(mentor, ED, open("O-DIFF"));
  assert.equal(started.amountCents, 4450);
});

test("a restored registration from before the ledger that a payment does not cover shows 'payment received' and cannot start a checkout", async () => {
  const { id } = await register(mentor);
  await da.payments.start(mentor, ED, open("O-OLD"));
  await da.registrations.setStatus(admin, id, "canceled");
  await capture("O-OLD");
  // As it stood before the ledger: no entries, no cached balance, and the price has gone up since.
  await db.batch([
    db.prepare("DELETE FROM registration_entry WHERE registration_id = ?").bind(id),
    db
      .prepare("UPDATE registration SET balance_cents = NULL, total_cents = 9000 WHERE id = ?")
      .bind(id),
  ]);
  await da.registrations.setStatus(admin, id, "active");
  const shown = await listed(id);
  assert.equal(shown?.paymentStatus, "unpaid");
  assert.deepEqual(shown?.paymentReceived, { amountCents: 4550, owedCents: null });
  await assert.rejects(
    da.payments.start(mentor, ED, open("O-REFUSED")),
    (error) => error instanceof ValidationError && /already received/.test(error.message),
  );
  // The organizer resolves it by hand, and the flag goes.
  await da.registrations.markPaid(admin, id, { method: "check", ref: "77" });
  assert.equal((await listed(id))?.paymentReceived, null);
});

test("a payer with 150 unpaid registrations can start a checkout", async () => {
  const many: Actor = { userId: "u-many", grants: [] } as Actor;
  await db
    .prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-many', 'many@example.com', 1, 1)",
    )
    .run();
  const rows = Array.from({ length: 150 }, (_, i) =>
    db.prepare(
      `INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, total_cents, created_at, updated_at) VALUES ('many-${i}', '${ED}', 'u-many', '${fee}', 'Student', 'A', 'B', 'many${i}@example.com', 4550, 1, 1)`,
    ),
  );
  await db.batch(rows);
  // A pending attempt on some of them makes the check that binds every id run.
  const first = await da.payments.start(many, ED, open("O-MANY-1"));
  assert.equal(first.amountCents, 150 * 4550);
  await db.prepare("UPDATE payment SET status = 'pending' WHERE id = ?").bind(first.id).run();
  await assert.rejects(
    da.payments.start(many, ED, open("O-MANY-2")),
    (error) => error instanceof ValidationError && /still being confirmed/.test(error.message),
  );
  const lines = await db
    .prepare("SELECT count(*) AS n FROM payment_registration WHERE payment_id = ?")
    .bind(first.id)
    .first<{ n: number }>();
  assert.equal(lines?.n, 150);
  await db.prepare("DELETE FROM registration WHERE registered_by_id = 'u-many'").run();
});

test("a capture for another amount is recorded, shown to the organizer, blocks a new checkout and is refunded in full to clear", async () => {
  const { id } = await register(mentor);
  const started = await da.payments.start(mentor, ED, open("O-MISMATCH"));
  assert.equal((await capture("O-MISMATCH", 4000)).outcome, "mismatch");
  const paid = await db
    .prepare("SELECT * FROM payment WHERE id = ?")
    .bind(started.id)
    .first<Record<string, unknown>>();
  assert.equal(paid?.status, "mismatch");
  assert.equal(paid?.captured_cents, 4000);
  assert.equal((await row(id))?.payment_status, "unpaid");
  assert.deepEqual((await listed(id))?.paymentReceived, { amountCents: 4000, owedCents: 4550 });
  await assert.rejects(da.payments.start(mentor, ED, open("O-X")), /already received/);
  // The payer's return page says it is being checked, not that nothing was charged.
  assert.equal((await da.payments.forCapture(mentor, started.id)).state, "review");
  // A repeat delivery changes nothing.
  assert.equal((await capture("O-MISMATCH", 4000)).outcome, "already");

  assert.equal(await events.refunded("paypal", "CAP-O-MISMATCH", 1000), "partial");
  assert.equal(await events.refunded("paypal", "CAP-O-MISMATCH", 4000), "refunded");
  assert.equal((await listed(id))?.paymentReceived, null);
  await da.payments.start(mentor, ED, open("O-AFTER"));
});

test("a registration paid online is not undone by hand while its payment stands; after the refund it may be", async () => {
  const { id } = await register(mentor);
  await da.payments.start(mentor, ED, open("O-PAID"));
  assert.equal((await capture("O-PAID")).outcome, "completed");
  for (const status of ["unpaid", "refunded", "waived"] as const) {
    await assert.rejects(
      da.registrations.setPayment(admin, id, status),
      (error) =>
        error instanceof ValidationError && /Refund it in PayPal first/.test(error.message),
      status,
    );
  }
  await assert.rejects(
    da.registrations.markPaid(admin, id, { method: "check", ref: "1" }),
    /Refund it in PayPal first/,
  );
  const same = await row(id);
  assert.equal(same?.payment_status, "paid");
  assert.equal(same?.payment_ref, "CAP-O-PAID");
  // The ledger's payment is what counts, whatever status the row shows.
  await db.prepare("UPDATE registration SET payment_status = 'unpaid' WHERE id = ?").bind(id).run();
  await assert.rejects(
    da.registrations.setPayment(admin, id, "unpaid"),
    /Refund it in PayPal first/,
  );
  await db.prepare("UPDATE registration SET payment_status = 'paid' WHERE id = ?").bind(id).run();
  assert.equal(await events.refunded("paypal", "CAP-O-PAID", 4550), "refunded");
  await da.registrations.setPayment(admin, id, "unpaid");
  assert.equal((await row(id))?.payment_status, "unpaid");
});

test("a retaken canceled row starts clean: not checked in, no organizer note", async () => {
  const email = "fresh@example.com";
  const { id } = await register(mentor, email);
  await da.registrations.checkIn(admin, ED, id, true);
  await db
    .prepare("UPDATE registration SET admin_note = 'vegetarian, call first' WHERE id = ?")
    .bind(id)
    .run();
  await da.registrations.cancelMine(mentor, id);
  await register(mentor, email);
  const again = await row(id);
  assert.equal(again?.status, "active");
  assert.equal(again?.checked_in_at, null);
  assert.equal(again?.admin_note, null);
});

test("an address on file is not joined by someone who registers with it for another person", async () => {
  await db.batch([
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-ana', 'Ana Known', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, created_at) VALUES ('pe-ana', 'p-ana', 'ana@example.com', 1)",
    ),
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-ana', 'ana@example.com', 1, 1)",
    ),
  ]);
  const free = await da.registrationCategories.create(admin, ED, {
    kind: "attendance",
    label: "Guest",
    amountCents: 0,
  });
  const make = (actor: Actor, email: string) =>
    da.registrations.register(actor, ED, {
      categoryId: free.id,
      firstName: "Ana",
      lastName: "Known",
      email,
      photoOk: true,
    });
  // The mentor types Ana's address: no link to her record, no membership for her.
  const typed = await make(mentor, "ana@example.com");
  assert.equal((await row(typed.id))?.person_id, null);
  const none = await db
    .prepare("SELECT count(*) AS n FROM membership WHERE registration_id = ?")
    .bind(typed.id)
    .first<{ n: number }>();
  assert.equal(none?.n, 0);
  await db.prepare("DELETE FROM registration WHERE id = ?").bind(typed.id).run();
  // Ana registers with her own address, proved by her sign-in: linked, with a membership.
  const own = await make({ userId: "u-ana", grants: [] } as Actor, "ana@example.com");
  assert.equal((await row(own.id))?.person_id, "p-ana");
  const member = await db
    .prepare("SELECT count(*) AS n FROM membership WHERE registration_id = ?")
    .bind(own.id)
    .first<{ n: number }>();
  assert.equal(member?.n, 1);
});

test("two registrations for the last place are not both withdrawn", async () => {
  const limited = await da.registrationCategories.create(admin, ED, {
    kind: "attendance",
    label: "Last seat",
    amountCents: 100,
    capacity: 1,
  });
  const go = (email: string) =>
    da.registrations.register(mentor, ED, {
      categoryId: limited.id,
      firstName: "R",
      lastName: "S",
      email,
      photoOk: true,
    });
  const results = await Promise.allSettled([go("race1@example.com"), go("race2@example.com")]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(await da.registrations.taken({ id: limited.id, kind: "attendance" }), 1);
});

test("a registrant cannot cancel once registration has closed, and a fee list is copied only once and never onto itself", async () => {
  const { id } = await register(mentor);
  await db.prepare("UPDATE edition SET status = 'complete' WHERE id = ?").bind(ED).run();
  await assert.rejects(
    da.registrations.cancelMine(mentor, id),
    (error) => error instanceof ValidationError && /not open/.test(error.message),
  );
  await db.prepare("UPDATE edition SET status = 'registration_open' WHERE id = ?").bind(ED).run();
  await db
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-new', 'fall-2027', 'Fall meeting', 'fall', 2027, 'draft', 1, 1)",
    )
    .run();
  // Two presses at once copy the list once: the second is undone and told why.
  const presses = await Promise.allSettled([
    da.registrationCategories.copyFrom(admin, "ed-new", ED),
    da.registrationCategories.copyFrom(admin, "ed-new", ED),
  ]);
  assert.deepEqual(presses.map((press) => press.status).sort(), ["fulfilled", "rejected"]);
  assert.match(String(presses.find((p) => p.status === "rejected")?.reason), /already has fees/);
  await assert.rejects(da.registrationCategories.copyFrom(admin, "ed-new", ED), /already has fees/);
  await assert.rejects(da.registrationCategories.copyFrom(admin, ED, ED), /another meeting/);
});

test("a payment or refund posted from an old page, or from another meeting's page, is refused", async () => {
  const { id } = await register(mentor);
  const seen = (await listed(id))?.revision ?? "";
  await da.registrations.markPaid(admin, id, { method: "check", ref: "1", revision: seen });
  await assert.rejects(
    da.registrations.markPaid(admin, id, { method: "check", ref: "1", revision: seen }),
    /changed while you were saving/,
  );
  await assert.rejects(
    da.registrations.recordRefund(admin, id, 100, undefined, seen),
    /changed while you were saving/,
  );
  await assert.rejects(da.registrations.requireInEdition(admin, "ed-elsewhere", id), NotFoundError);
});

test("a limit set on a fee while someone is registering for it is still held", async () => {
  await register(mentor, "first-in@example.com");
  const racing = actingBefore(db, /^$/, () =>
    db.prepare("UPDATE registration_category SET capacity = 1 WHERE id = ?").bind(fee).run(),
  );
  await assert.rejects(
    racing.registrations.register(mentor, ED, {
      categoryId: fee,
      firstName: "Late",
      lastName: "Comer",
      email: "late@example.com",
      photoOk: true,
    }),
    // The write is refused; sending again reads the limit and says the fee is full.
    (error) =>
      error instanceof ValidationError && /changed while you were saving/.test(error.message),
  );
  await db.prepare("UPDATE registration_category SET capacity = NULL WHERE id = ?").bind(fee).run();
});

test("a refund PayPal reports with a capture is remembered, so a later part refund adds to it", async () => {
  await register(mentor, "part@example.com");
  const started = await da.payments.start(mentor, ED, open("O-PART"));
  await events.completed("paypal", "O-PART", {
    captureId: "CAP-O-PART",
    amountCents: started.amountCents,
    currency: "usd",
    refundedCents: 1000,
    refunds: [{ id: "R-1", amountCents: 1000 }],
  });
  const one = { id: "R-1", amountCents: 1000, cumulative: false };
  const two = { id: "R-2", amountCents: 500, cumulative: false };
  const held = async () =>
    (
      await db
        .prepare("SELECT refunded_cents AS n FROM payment WHERE id = ?")
        .bind(started.id)
        .first<{ n: number }>()
    )?.n;
  await events.refunded("paypal", "CAP-O-PART", 500, two);
  assert.equal(await held(), 1500);
  // PayPal's own report of the first one, arriving late, is not counted twice.
  await events.refunded("paypal", "CAP-O-PART", 1000, one);
  assert.equal(await held(), 1500);
});
