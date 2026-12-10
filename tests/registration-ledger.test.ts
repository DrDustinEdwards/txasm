import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Miniflare } from "miniflare";
import { type Actor, getPaymentEvents } from "../app/lib/data-access";
import { openTestData } from "./d1";

// The registration ledger: refunds PayPal reports for part of a payment, refunds an organizer records, a payment that
// arrives for a registration already settled by hand, and the same webhook arriving twice.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let events: ReturnType<typeof getPaymentEvents>;
const ED = "ed-led";
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: ED }] } as Actor;
const prof: Actor = { userId: "u-prof", grants: [] } as Actor;
let student = "";
let postdoc = "";
let serial = 0;
let order = 0;

const row = (id: string) =>
  db.prepare("SELECT * FROM registration WHERE id = ?").bind(id).first<Record<string, unknown>>();
const listed = async (id: string) =>
  (await da.registrations.listForEdition(admin, ED)).find((r) => r.id === id);
const entries = async (id: string, kind: string) =>
  (
    await db
      .prepare("SELECT amount_cents FROM registration_entry WHERE registration_id = ? AND kind = ?")
      .bind(id, kind)
      .all<{ amount_cents: number }>()
  ).results.map((r) => r.amount_cents);
const register = (fee: string) =>
  da.registrations.register(prof, ED, {
    categoryId: fee,
    firstName: "Pat",
    lastName: "Lee",
    email: `pat${++serial}@example.com`,
    badgeName: null,
    dietary: null,
    photoOk: false,
    addons: {},
  });
const open = (orderId: string) => async () => ({
  provider: "paypal" as const,
  orderId,
  approveUrl: `https://pay.example/${orderId}`,
});
const capture = (orderId: string, amountCents: number) =>
  events.completed("paypal", orderId, {
    captureId: `CAP-${orderId}`,
    amountCents,
    currency: "usd",
  });
// Everything the professor owes, paid in one online payment.
const payOnline = async () => {
  const orderId = `O-${++order}`;
  const started = await da.payments.start(prof, ED, open(orderId));
  await capture(orderId, started.amountCents);
  return { orderId, captureId: `CAP-${orderId}` };
};

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  events = getPaymentEvents({ DB: db } as unknown as Env);
  const user = (id: string) =>
    db
      .prepare("INSERT INTO user (id, email, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
      .bind(id, `${id}@example.com`, id);
  await db.batch([
    user("u-admin"),
    user("u-chair"),
    user("u-prof"),
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, created_at, updated_at) VALUES (?, ?, ?, 'spring', 2027, 'registration_open', ?, 1, 1)",
      )
      .bind(ED, ED, "Meeting", Date.now() + 30 * 86_400_000),
  ]);
  const fee = (label: string, amountCents: number) =>
    da.registrationCategories.create(admin, ED, { kind: "attendance", label, amountCents });
  student = (await fee("Student", 5000)).id;
  postdoc = (await fee("Postdoc", 9000)).id;
});

beforeEach(async () => {
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
});

after(() => mf.dispose());

test("a registration's charge is a ledger entry, and its balance is cached with it", async () => {
  const { id } = await register(student);
  assert.deepEqual(await entries(id, "charge"), [5000]);
  assert.equal((await row(id))?.balance_cents, 5000);
  await da.registrations.markPaid(chair, id, { method: "check", ref: "1042" });
  assert.deepEqual(await entries(id, "payment"), [-5000]);
  assert.equal((await row(id))?.balance_cents, 0);
  assert.equal((await row(id))?.payment_status, "paid");
});

test("a refund PayPal reports for part of a group payment is held unassigned until an organizer assigns it", async () => {
  const a = await register(student);
  const b = await register(postdoc);
  const { captureId } = await payOnline();
  assert.equal(await events.refunded("paypal", captureId, 2000), "partial");
  // Nobody is marked refunded by it, and the list says a refund was received that no one has yet.
  assert.equal((await row(a.id))?.payment_status, "paid");
  assert.equal((await row(b.id))?.payment_status, "paid");
  assert.equal((await listed(a.id))?.refundNotAssignedCents, 2000);
  assert.equal((await listed(b.id))?.refundNotAssignedCents, 2000);

  await da.registrations.recordRefund(chair, a.id, 2000);
  assert.equal((await listed(a.id))?.paidCents, 3000);
  assert.equal((await listed(a.id))?.refundNotAssignedCents, 0);
  assert.equal((await listed(b.id))?.refundNotAssignedCents, 0);
  assert.equal((await listed(b.id))?.paidCents, 9000);
  assert.equal((await row(a.id))?.payment_status, "paid");
  // The refund of the registration it was for leaves what is held for it, and its balance owes the difference.
  assert.equal((await row(a.id))?.balance_cents, 2000);
});

test("a refund of the whole capture clears every registration it paid for, once", async () => {
  const a = await register(student);
  const b = await register(postdoc);
  const { captureId } = await payOnline();
  assert.equal(await events.refunded("paypal", captureId, 14000), "refunded");
  assert.equal((await row(a.id))?.payment_status, "refunded");
  assert.equal((await row(b.id))?.payment_status, "refunded");
  assert.deepEqual(await entries(a.id, "refund"), [5000]);
  assert.deepEqual(await entries(b.id, "refund"), [9000]);
  // The same webhook again writes nothing more.
  assert.equal(await events.refunded("paypal", captureId, 14000), "already");
  assert.deepEqual(await entries(a.id, "refund"), [5000]);
});

test("a canceled paid registration's refund is recorded by amount, which clears the refund due", async () => {
  const { id } = await register(student);
  await da.registrations.markPaid(chair, id, { method: "check", ref: "7" });
  await da.registrations.setStatus(chair, id, "canceled");
  assert.equal((await listed(id))?.refundOwedCents, 5000);
  await da.registrations.recordRefund(chair, id, 5000);
  assert.equal((await listed(id))?.refundOwedCents, 0);
  assert.equal((await row(id))?.payment_status, "refunded");
});

test("a check recorded for one registration while a group payment is open leaves its share owed back", async () => {
  const a = await register(student);
  const b = await register(postdoc);
  const orderId = `O-${++order}`;
  const started = await da.payments.start(prof, ED, open(orderId));
  assert.equal(started.amountCents, 14000);
  await da.registrations.markPaid(chair, a.id, { method: "check", ref: "88" });
  await capture(orderId, 14000);
  assert.equal((await row(a.id))?.payment_status, "paid");
  assert.equal((await row(b.id))?.payment_status, "paid");
  // The check and the online share both paid for the first registration: the second is owed back.
  assert.equal((await row(a.id))?.balance_cents, -5000);
  assert.equal((await listed(a.id))?.refundOwedCents, 5000);
  assert.equal((await listed(b.id))?.refundOwedCents, 0);
});

test("a webhook arriving twice writes each entry once", async () => {
  const { id } = await register(student);
  const orderId = `O-${++order}`;
  await da.payments.start(prof, ED, open(orderId));
  await capture(orderId, 5000);
  await capture(orderId, 5000);
  assert.deepEqual(await entries(id, "payment"), [-5000]);
  assert.equal((await row(id))?.balance_cents, 0);
});

test("only an organizer of the meeting records a refund, and not more than was paid", async () => {
  const { id } = await register(student);
  await da.registrations.markPaid(chair, id, { method: "check", ref: "9" });
  await assert.rejects(da.registrations.recordRefund(prof, id, 1000));
  await assert.rejects(da.registrations.recordRefund(chair, id, 5001), /more than/);
  await assert.rejects(da.registrations.recordRefund(chair, id, 12.5), /amount/);
});

test("the backfill script gives a registration from before the ledger the entries its status implies, once", async () => {
  const legacy = (id: string, status: string) =>
    db
      .prepare(
        `INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, total_cents, payment_status, status, created_at, updated_at) VALUES (?, ?, 'u-prof', ?, 'Student', 'Old', 'Row', ?, 5000, ?, 'active', 1, 1)`,
      )
      .bind(id, ED, student, `${id}@example.com`, status);
  const kinds = ["unpaid", "paid", "refunded", "waived"];
  await db.batch(kinds.map((kind) => legacy(`old-${kind}`, kind)));
  const script = readFileSync("scripts/backfill-registration-entries.sql", "utf8")
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join(" ")
    .split(";")
    .map((statement) => statement.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const run = () => db.batch(script.map((statement) => db.prepare(statement)));
  await run();
  await run();
  const balances = Object.fromEntries(
    await Promise.all(
      kinds.map(async (kind) => [kind, (await row(`old-${kind}`))?.balance_cents] as const),
    ),
  );
  assert.deepEqual(balances, { unpaid: 5000, paid: 0, refunded: 5000, waived: 0 });
  assert.deepEqual(await entries("old-paid", "payment"), [-5000]);
  assert.deepEqual(await entries("old-refunded", "refund"), [5000]);
  assert.deepEqual(await entries("old-waived", "waiver"), [-5000]);
  assert.deepEqual(await entries("old-unpaid", "charge"), [5000]);
  // A refunded registration owes nothing, whatever its ledger sums to.
  assert.equal((await listed("old-refunded"))?.balanceCents, 0);
  // The status the ledger implies is the one it already had.
  assert.equal((await listed("old-paid"))?.paidCents, 5000);
});
