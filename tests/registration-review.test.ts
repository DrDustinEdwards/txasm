import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  getNotices,
  getPaymentEvents,
  getRetention,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import { PriceMovedError } from "../app/lib/data-access/registration-change-types";
import { runChange } from "../app/lib/registration-change.server";
import { TOO_MANY } from "../app/lib/rate-limits.server";
import { countingLimiter } from "./rate-limiter";
import { insertUser, openTestData, registrationRow, stubCheckout } from "./d1";

// The fixes from the independent review of the registration ledger: money on a canceled registration, the arithmetic of
// a waived one, out-of-order refunds, two writers on one pre-ledger row, a backfill running beside the app, who controls
// a registration once it is handed over, what the change page sends, and the rest of its list.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let events: ReturnType<typeof getPaymentEvents>;
const ED = "ed-rev";
const DAY = 86_400_000;
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: ED }] } as Actor;
const prof: Actor = { userId: "u-prof", grants: [] } as Actor;
let student = "";
let postdoc = "";
let reception = "";
let serial = 0;
let order = 0;

const row = (id: string) => registrationRow(db, id);
const listed = async (id: string, actor: Actor = admin) =>
  (await da.registrations.listForEdition(actor, ED)).find((r) => r.id === id);
const entries = async (id: string, kind: string) => {
  const found = await db
    .prepare(
      "SELECT amount_cents AS n FROM registration_entry WHERE kind = ?2 AND registration_id = ?1",
    )
    .bind(id, kind)
    .all<{ n: number }>();
  return found.results.map((r: { n: number }) => r.n);
};
const register = (fee: string, email = `pat${++serial}@example.com`, addons = {}) =>
  da.registrations.register(prof, ED, {
    firstName: "Pat",
    lastName: "Lee",
    badgeName: "Dr. Pat",
    dietary: "Vegetarian",
    categoryId: fee,
    email,
    photoOk: true,
    addons,
  });
const open = stubCheckout;
const capture = (orderId: string, amountCents: number) =>
  events.completed("paypal", orderId, {
    captureId: `CAP-${orderId}`,
    amountCents,
    currency: "usd",
  });
const payOnline = async (actor: Actor = prof) => {
  const orderId = `O-${++order}`;
  const started = await da.payments.start(actor, ED, open(orderId));
  await capture(orderId, started.amountCents);
  return { orderId, captureId: `CAP-${orderId}` };
};
// A registration as it was before the ledger: no entries, no cached balance.
const legacy = async (id: string) => {
  await db.batch([
    db.prepare("DELETE FROM registration_entry WHERE registration_id = ?").bind(id),
    db.prepare("UPDATE registration SET balance_cents = NULL WHERE id = ?").bind(id),
  ]);
};
const paymentRow = (captureId: string) =>
  db
    .prepare("SELECT * FROM payment WHERE provider_capture_id = ?")
    .bind(captureId)
    .first<Record<string, unknown>>();

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  events = getPaymentEvents({ DB: db } as unknown as Env);
  const user = (id: string, email?: string) => insertUser(db, id, email);
  await db.batch([
    user("u-admin"),
    user("u-chair"),
    user("u-prof"),
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, created_at, updated_at) VALUES (?, ?, 'Meeting', 'spring', 2027, 'registration_open', ?, 1, 1)",
      )
      .bind(ED, ED, Date.now() + 30 * DAY),
  ]);
  const fee = (label: string, amountCents: number) =>
    da.registrationCategories.create(admin, ED, { kind: "attendance", label, amountCents });
  student = (await fee("Student", 5000)).id;
  postdoc = (await fee("Postdoc", 9000)).id;
  reception = (
    await da.registrationCategories.create(admin, ED, {
      kind: "addon",
      label: "Reception",
      amountCents: 3000,
      earlyAmountCents: 2000,
      earlyUntil: new Date(Date.now() + 5 * DAY),
    })
  ).id;
});

beforeEach(async () => {
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
});

after(() => mf.dispose());

// Item 1
test("a capture that lands after the registration was canceled is on its ledger, and all of it is owed back", async () => {
  const { id } = await register(student);
  const orderId = `O-${++order}`;
  await da.payments.start(prof, ED, open(orderId));
  await da.registrations.setStatus(admin, id, "canceled");
  await capture(orderId, 5000);
  assert.deepEqual(await entries(id, "payment"), [-5000]);
  assert.equal((await row(id))?.balance_cents, 0);
  const shown = await listed(id);
  assert.equal(shown?.paidCents, 5000);
  assert.equal(shown?.refundOwedCents, 5000);
  // Returned by hand, it is settled.
  await da.registrations.recordRefund(chair, id, 5000);
  assert.equal((await listed(id))?.refundOwedCents, 0);
});

// Item 2
test("a waived registration made cheaper owes nothing back, in the quote, the list and the email", async () => {
  const { id } = await register(postdoc);
  await da.registrations.setPayment(admin, id, "waived");
  const quote = await da.registrationChanges.quote(prof, id, { categoryId: student, addons: {} });
  assert.equal(quote.refundDueCents, 0);
  assert.equal(quote.balanceCents, 0);
  assert.equal(Object.is(quote.paidCents, -0), false);
  await da.registrationChanges.change(prof, id, { categoryId: student, addons: {} });
  const shown = await listed(id);
  assert.equal(shown?.refundOwedCents, 0);
  assert.equal(Object.is(shown?.paidCents, -0), false);
  assert.equal(shown?.paidCents, 0);
  assert.equal((await row(id))?.balance_cents, 0);
  assert.equal((await row(id))?.payment_status, "waived");
  const notice = await getNotices({ DB: db } as unknown as Env).registration(id);
  assert.equal(notice?.balanceCents, 0);
});

// Item 3
test("cumulative refund totals arriving out of order never lower what is refunded", async () => {
  const { id } = await register(postdoc);
  const { captureId } = await payOnline();
  await events.refunded("paypal", captureId, 3000, {
    id: "R1",
    amountCents: 3000,
    cumulative: true,
  });
  await events.refunded("paypal", captureId, 2000, {
    id: "R0",
    amountCents: 2000,
    cumulative: true,
  });
  assert.equal((await paymentRow(captureId))?.refunded_cents, 3000);
  assert.equal((await row(id))?.payment_status, "paid");
});

// Item 11f
test("refund events with an empty id still add up", async () => {
  await register(postdoc);
  const { captureId } = await payOnline();
  await events.refunded("paypal", captureId, 2000, {
    id: "",
    amountCents: 2000,
    cumulative: false,
  });
  await events.refunded("paypal", captureId, 1000, {
    id: "",
    amountCents: 1000,
    cumulative: false,
  });
  assert.equal((await paymentRow(captureId))?.refunded_cents, 3000);
});

// Item 4
test("two writers on one pre-ledger registration write its entries once and one of them is refused", async () => {
  const { id } = await register(student);
  await legacy(id);
  const results = await Promise.allSettled([
    da.registrations.markPaid(admin, id, { method: "check", ref: "1" }),
    da.registrations.setPayment(admin, id, "waived"),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.deepEqual(await entries(id, "charge"), [5000]);
  const sum = await db
    .prepare("SELECT sum(amount_cents) AS n FROM registration_entry WHERE registration_id = ?")
    .bind(id)
    .first<{ n: number }>();
  assert.equal((await row(id))?.balance_cents, sum?.n);
});

test("two refunds recorded at once on one pre-ledger registration are not both taken", async () => {
  const { id } = await register(student);
  await da.registrations.markPaid(chair, id, { method: "check", ref: "2" });
  await da.registrations.setStatus(chair, id, "canceled");
  await legacy(id);
  await db.prepare("UPDATE registration SET payment_status = 'paid' WHERE id = ?").bind(id).run();
  const results = await Promise.allSettled([
    da.registrations.recordRefund(chair, id, 5000),
    da.registrations.recordRefund(chair, id, 5000),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.deepEqual(await entries(id, "refund"), [5000]);
});

// Item 5
test("a backfill that runs a statement at a time beside an app write leaves one entry of each kind", async () => {
  const { id } = await register(student);
  await da.registrations.markPaid(chair, id, { method: "check", ref: "3" });
  await legacy(id);
  const statements = readFileSync(
    new URL("../scripts/backfill-registration-entries.sql", import.meta.url),
    "utf8",
  )
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  assert.ok(statements.length >= 5);
  // The first statement (the charge) runs, then the app writes the row, then the rest of the script runs.
  await db.prepare(statements[0]).run();
  await da.registrations.setStatus(chair, id, "canceled");
  for (const statement of statements.slice(1)) await db.prepare(statement).run();
  assert.deepEqual(await entries(id, "charge"), [5000]);
  assert.deepEqual(await entries(id, "payment"), [-5000]);
  assert.equal((await row(id))?.balance_cents, 0);
  // Run through again, nothing more is written.
  for (const statement of statements) await db.prepare(statement).run();
  assert.deepEqual(await entries(id, "charge"), [5000]);
  assert.deepEqual(await entries(id, "payment"), [-5000]);
});

// A registrant and the person they hand a registration to, each with an account of their own.
const people = async () => {
  const n = ++serial;
  const maker: Actor = { userId: `u-maker${n}`, grants: [] } as Actor;
  const person: Actor = { userId: `u-person${n}`, grants: [] } as Actor;
  await db.batch([
    insertUser(db, maker.userId, `maker${n}@example.com`),
    insertUser(db, person.userId, `person${n}@example.com`),
  ]);
  const makeFor = (email: string, fee = student) =>
    da.registrations.register(maker, ED, {
      categoryId: fee,
      firstName: "Pat",
      lastName: "Lee",
      email,
      photoOk: true,
    });
  const handOver = (id: string) =>
    da.registrationChanges.handOver(maker, id, {
      firstName: "Nia",
      lastName: "Newcomer",
      email: `person${n}@example.com`,
    });
  return { n, maker, person, makeFor, handOver };
};

// Item 6
test("handing over a registration its maker registered for themself passes control to the new person", async () => {
  const { maker, person, makeFor, handOver } = await people();
  const { id } = await makeFor(`maker${serial}@example.com`);
  await handOver(id);
  assert.equal((await row(id))?.held_by_attendee, 1);
  // The new person, signed in with that email, manages it.
  assert.ok((await da.registrations.listMine(person, ED)).some((r) => r.id === id));
  assert.equal((await da.registrationChanges.options(person, id)).registration.id, id);
  const started = await da.payments.start(person, ED, open(`O-${++order}`));
  assert.equal(started.amountCents, 5000);
  // The previous person sees a receipt, and nothing to change, answer, pay or check in with.
  assert.deepEqual(
    (await da.registrations.listMine(maker, ED)).filter((r) => r.id === id),
    [],
  );
  await assert.rejects(da.registrationChanges.options(maker, id), NotFoundError);
  await assert.rejects(
    da.registrationOwn.updateAnswers(maker, id, { photoOk: false } as never),
    NotFoundError,
  );
  const handed = (await da.registrationOwn.handedOver(maker)).find((r) => r.id === id);
  assert.ok(handed);
  assert.deepEqual(Object.keys(handed).sort(), [
    "balanceCents",
    "currency",
    "edition",
    "editionId",
    "id",
    "paymentStatus",
    "status",
    "totalCents",
  ]);
  const theirs = (await da.registrationOwn.receipt(maker, id)).registration;
  assert.deepEqual(
    [
      theirs.id,
      theirs.firstName,
      theirs.lastName,
      theirs.email,
      theirs.institution,
      theirs.paymentRef,
    ],
    [id, "Handed over", "", "", null, null],
  );
  assert.equal((await da.registrationOwn.receipt(person, id)).registration.lastName, "Newcomer");
  assert.equal(
    (await da.checkIn.mine(maker, ED)).some((r) => r.id === id),
    false,
  );
  assert.equal(
    (await da.checkIn.mine(person, ED)).some((r) => r.id === id),
    true,
  );
});

test("an organizer who registered someone else keeps control after the hand-over", async () => {
  const { maker, person, makeFor, handOver } = await people();
  const { id } = await makeFor(`someone-else${serial}@example.com`);
  await handOver(id);
  assert.equal((await row(id))?.held_by_attendee, 0);
  assert.equal((await da.registrationChanges.options(maker, id)).registration.id, id);
  assert.equal(
    (await da.registrations.listMine(person, ED)).some((r) => r.id === id),
    false,
  );
  assert.equal(
    (await da.registrationOwn.handedOver(maker)).some((r) => r.id === id),
    false,
  );
});

test("a refund owed stays owed to the person who paid, after a hand-over", async () => {
  const { maker, makeFor, handOver } = await people();
  const { id } = await makeFor(`maker${serial}@example.com`);
  const { captureId } = await payOnline(maker);
  await handOver(id);
  assert.equal((await paymentRow(captureId))?.payer_id, maker.userId);
  await da.registrations.setStatus(chair, id, "canceled");
  assert.equal((await listed(id))?.refundOwedCents, 5000);
});

// Item 6 and 11i: a checkout open at the hand-over, and the old person's state
test("a hand-over closes an open checkout, clears the old person's note and a pending prune of them", async () => {
  const { maker, makeFor, handOver } = await people();
  const { id } = await makeFor(`maker${serial}@example.com`);
  const orderId = `O-${++order}`;
  await da.payments.start(maker, ED, open(orderId));
  await db
    .prepare(
      "UPDATE registration SET admin_note = 'owes a favor', account_deleted_at = 1 WHERE id = ?",
    )
    .bind(id)
    .run();
  await handOver(id);
  const stored = await row(id);
  assert.equal(stored?.admin_note, null);
  assert.equal(stored?.account_deleted_at, null);
  const attempt = await db
    .prepare("SELECT status FROM payment WHERE provider_order_id = ?")
    .bind(orderId)
    .first<{ status: string }>();
  assert.equal(attempt?.status, "failed");
  // A capture that still lands is money taken, so it is recorded on the registration it covered and never lost.
  await capture(orderId, 5000);
  assert.deepEqual(await entries(id, "payment"), [-5000]);
  // The prune of deleted accounts cannot reach it.
  await db
    .prepare("UPDATE edition SET status = 'complete', meeting_ends_at = 1 WHERE id = ?")
    .bind(ED)
    .run();
  await getRetention({ DB: db } as unknown as Env).prune(new Date(Date.now() + 3650 * DAY));
  await db
    .prepare("UPDATE edition SET status = 'registration_open', meeting_ends_at = NULL WHERE id = ?")
    .bind(ED)
    .run();
  assert.equal((await row(id))?.first_name, "Nia");
});

// Item 11h
test("a hand-over to a taken address and to a canceled one say the same thing", async () => {
  const taken = await register(student, "taken@example.com");
  const canceled = await register(student, "gone@example.com");
  await da.registrations.setStatus(admin, canceled.id, "canceled");
  const { id } = await register(student);
  const message = async (email: string) => {
    try {
      await da.registrationChanges.handOver(prof, id, { firstName: "A", lastName: "B", email });
    } catch (error) {
      return (error as Error).message;
    }
    return "";
  };
  assert.ok(taken && (await message("taken@example.com")).length > 0);
  assert.equal(await message("taken@example.com"), await message("gone@example.com"));
});

// Item 7
test("the change page's data holds only what its form needs, for a registrant and for a chair", async () => {
  const { id } = await register(postdoc);
  await db
    .prepare(
      "UPDATE registration SET admin_note = 'secret-note', person_id = NULL, payment_ref = 'REF-SECRET' WHERE id = ?",
    )
    .bind(id)
    .run();
  for (const actor of [prof, chair, admin]) {
    const options = await da.registrationChanges.options(actor, id);
    const text = JSON.stringify(options);
    for (const secret of ["secret-note", "REF-SECRET", "Vegetarian", "Dr. Pat"]) {
      assert.ok(secret && !text.includes(secret), `${secret} is not sent`);
    }
    for (const key of [
      "adminNote",
      "personId",
      "checkInCode",
      "dietary",
      "accessNeeds",
      "emergencyContact",
    ]) {
      assert.equal(key in options.registration, false, key);
    }
  }
});

// Item 8
test("a whole-capture refund does not refund a check-paid registration the capture did not pay", async () => {
  const a = await register(student);
  const b = await register(postdoc);
  const orderId = `O-${++order}`;
  await da.payments.start(prof, ED, open(orderId));
  await da.registrations.markPaid(chair, a.id, { method: "check", ref: "88" });
  // The capture is for another amount than asked, so it pays neither registration.
  await capture(orderId, 10000);
  const captureId = `CAP-${orderId}`;
  await events.refunded("paypal", captureId, 10000);
  assert.equal((await row(a.id))?.payment_status, "paid");
  assert.deepEqual(await entries(a.id, "refund"), []);
  assert.ok(b.id);
});

test("a pre-ledger registration is refunded by a whole refund only when its payment reference is the capture", async () => {
  const a = await register(student);
  const b = await register(postdoc);
  const { captureId } = await payOnline();
  await legacy(a.id);
  await legacy(b.id);
  await db.prepare("UPDATE registration SET payment_ref = 'CHECK-7' WHERE id = ?").bind(a.id).run();
  assert.equal(await events.refunded("paypal", captureId, 14000), "refunded");
  assert.equal((await row(a.id))?.payment_status, "paid");
  assert.equal((await row(b.id))?.payment_status, "refunded");
  assert.deepEqual(await entries(b.id, "refund"), [9000]);
});

// Item 9
test("the prune that blanks a registration's name blanks its ledger texts too", async () => {
  const { id } = await register(student);
  await db.batch([
    db
      .prepare(
        "INSERT INTO registration_entry (id, registration_id, edition_id, kind, amount_cents, currency, from_text, to_text, note, created_at) VALUES ('e-text', ?, ?, 'transfer', 0, 'usd', 'Pat Lee', 'Sam Roe', 'Pat asked', 1)",
      )
      .bind(id, ED),
    db.prepare("UPDATE registration SET account_deleted_at = 1 WHERE id = ?").bind(id),
    db.prepare("UPDATE edition SET status = 'complete', meeting_ends_at = 1 WHERE id = ?").bind(ED),
  ]);
  await getRetention({ DB: db } as unknown as Env).prune(new Date(Date.now() + 3650 * DAY));
  await db
    .prepare("UPDATE edition SET status = 'registration_open', meeting_ends_at = NULL WHERE id = ?")
    .bind(ED)
    .run();
  const entry = await db
    .prepare("SELECT from_text, to_text, note FROM registration_entry WHERE id = 'e-text'")
    .first<Record<string, unknown>>();
  assert.deepEqual(entry, { from_text: null, to_text: null, note: null });
  assert.equal((await row(id))?.first_name, "Deleted");
});

// Item 10
test("a confirm carries the total that was reviewed, and a price that moved asks again", async () => {
  const { id } = await register(student);
  const input = { categoryId: postdoc, addons: {} };
  const quote = await da.registrationChanges.quote(prof, id, input);
  await assert.rejects(
    da.registrationChanges.change(prof, id, input, Date.now(), quote.toTotalCents + 100),
    (error) => error instanceof PriceMovedError && error.quote.toTotalCents === quote.toTotalCents,
  );
  assert.equal((await row(id))?.total_cents, 5000);
  await da.registrationChanges.change(prof, id, input, Date.now(), quote.toTotalCents);
  assert.equal((await row(id))?.total_cents, 9000);
});

// Item 11a
test("marking a registration with payments on its ledger waived is refused", async () => {
  const { id } = await register(student);
  await da.registrations.markPaid(chair, id, { method: "check", ref: "9" });
  await assert.rejects(
    da.registrations.setPayment(chair, id, "waived"),
    (error) => error instanceof ValidationError && /Payments are recorded/.test(error.message),
  );
  assert.equal((await row(id))?.payment_status, "paid");
});

// Item 11c and 11d
test("a refund recorded for a registration that is not owed back leaves no balance for it to pay", async () => {
  const { id } = await register(student);
  const { captureId } = await payOnline();
  await events.refunded("paypal", captureId, 2000, {
    id: "R-1",
    amountCents: 2000,
    cumulative: false,
  });
  await da.registrations.recordRefund(chair, id, 2000);
  assert.equal((await row(id))?.balance_cents, 0);
  assert.equal((await listed(id))?.balanceCents, 0);
  await assert.rejects(da.payments.start(prof, ED, open(`O-${++order}`)), /nothing to pay/i);
});

test("a refund recorded for a check-paid registration does not touch a payment that did not cover it", async () => {
  const online = await register(postdoc);
  const { captureId } = await payOnline();
  const check = await register(student);
  await da.registrations.markPaid(chair, check.id, { method: "check", ref: "5" });
  await da.registrations.setStatus(chair, check.id, "canceled");
  await da.registrations.recordRefund(chair, check.id, 5000);
  assert.equal((await paymentRow(captureId))?.refunded_cents, 0);
  assert.equal((await row(online.id))?.payment_status, "paid");
});

// Item 11g
test("an add-on keeps its early price for the units already bought, and the units added later pay today's", async () => {
  const { id } = await register(student, undefined, { [reception]: 1 });
  assert.equal((await row(id))?.total_cents, 7000);
  const later = Date.now() + 6 * DAY;
  const quote = await da.registrationChanges.quote(
    prof,
    id,
    { categoryId: student, addons: { [reception]: 2 } },
    later,
  );
  assert.equal(quote.toTotalCents, 5000 + 2000 + 3000);
});

// The rest of the legacy paths, with no backfill
test("a pre-ledger registration is settled by a capture", async () => {
  const { id } = await register(student);
  await legacy(id);
  await payOnline();
  assert.equal((await row(id))?.payment_status, "paid");
  assert.deepEqual(await entries(id, "charge"), [5000]);
  assert.deepEqual(await entries(id, "payment"), [-5000]);
  assert.equal((await row(id))?.balance_cents, 0);
});

test("a pre-ledger paid registration is changed, and the difference owed is charged", async () => {
  const { id } = await register(student);
  await da.registrations.markPaid(chair, id, { method: "check", ref: "6" });
  await legacy(id);
  await da.registrationChanges.change(prof, id, { categoryId: postdoc, addons: {} });
  assert.equal((await row(id))?.balance_cents, 4000);
  assert.deepEqual(await entries(id, "payment"), [-5000]);
  assert.deepEqual(await entries(id, "adjustment"), [4000]);
});

test("a pre-ledger registration is marked paid and has a refund recorded", async () => {
  const { id } = await register(student);
  await legacy(id);
  await da.registrations.markPaid(chair, id, { method: "check", ref: "7" });
  assert.deepEqual(await entries(id, "charge"), [5000]);
  assert.deepEqual(await entries(id, "payment"), [-5000]);
  await da.registrations.setStatus(chair, id, "canceled");
  await da.registrations.recordRefund(chair, id, 5000);
  assert.equal((await row(id))?.payment_status, "refunded");
  assert.equal((await listed(id))?.balanceCents, 0);
});

test("a whole-refund webhook on a pre-ledger registration refunds it without a backfill", async () => {
  const { id } = await register(student);
  const { captureId } = await payOnline();
  await legacy(id);
  await db
    .prepare("UPDATE registration SET payment_status = 'paid', payment_ref = ? WHERE id = ?")
    .bind(captureId, id)
    .run();
  assert.equal(await events.refunded("paypal", captureId, 5000), "refunded");
  assert.equal((await row(id))?.payment_status, "refunded");
  assert.deepEqual(await entries(id, "refund"), [5000]);
});

test("the notice of a hand-over goes to the person who gave the registration up", async () => {
  const { n, maker, makeFor } = await people();
  const { id } = await makeFor(`maker${serial}@example.com`);
  const form = new FormData();
  form.set("intent", "handover");
  form.set("firstName", "Nia");
  form.set("lastName", "Newcomer");
  form.set("email", `person${n}@example.com`);
  const env = { DB: db, BETTER_AUTH_URL: "https://txasm.test" } as unknown as Env;
  await db.prepare("DELETE FROM sent_email").run();
  assert.ok("changed" in (await runChange(da, env, maker, id, form)));
  assert.equal((await row(id))?.held_by_attendee, 1);
  const sent = await db.prepare("SELECT to_email, subject FROM sent_email").all();
  assert.deepEqual(sent.results, [
    { to_email: `maker${serial}@example.com`, subject: "Registration handed over for Meeting" },
  ]);
});

// The new actions are rate limited
test("the change page's actions stop an account after its limit", async () => {
  const { id } = await register(student);
  const { limiter } = countingLimiter();
  const env = { RATE_LIMITER: limiter } as unknown as Env;
  const form = new FormData();
  form.set("intent", "none");
  let last: unknown = null;
  for (let i = 0; i < 61; i += 1) last = await runChange(da, env, prof, id, form);
  assert.deepEqual(last, { error: TOO_MANY });
});
