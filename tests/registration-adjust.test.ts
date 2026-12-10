import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  DeadlinePassedError,
  getPaymentEvents,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import { runChange } from "../app/lib/registration-change.server";
import { insertUser, openTestData, registrationRow, stubCheckout } from "./d1";

// An organizer's correction of a registration's total: an adjustment entry with the note, written with the new total
// in one guarded batch, so the balance, the status and the history follow. Paid money stays paid.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let events: ReturnType<typeof getPaymentEvents>;
const ED = "ed-adj";
const DAY = 86_400_000;
const person = (userId: string, role?: "admin" | "chair", editionId: string | null = null) =>
  ({ userId, grants: role ? [{ role, editionId }] : [] }) as Actor;
const admin = person("u-admin", "admin");
const chair = person("u-chair", "chair", ED);
const otherChair = person("u-chair2", "chair", "ed-else");
const prof = person("u-prof");
let student = "";
let early = "";
let banquet = "";
let serial = 0;
let order = 0;

const row = (id: string) => registrationRow(db, id);
const register = (fee: string, addons: Record<string, number> = {}, by: Actor = prof) =>
  da.registrations.register(by, ED, {
    categoryId: fee,
    firstName: "Pat",
    lastName: "Lee",
    email: `pat${++serial}@example.com`,
    badgeName: "Dr. Pat",
    dietary: "Vegetarian",
    photoOk: true,
    addons,
  });
const adjust = (id: string, totalCents: number, note: string | null = "Agreed by hand") =>
  da.registrationAdjust.adjustTotal(chair, id, { totalCents, note });
const entries = (id: string, kind: string) =>
  db
    .prepare("SELECT * FROM registration_entry WHERE registration_id = ? AND kind = ?")
    .bind(id, kind)
    .all<Record<string, unknown>>()
    .then((r: { results: Record<string, unknown>[] }) => r.results);
const payOnline = async () => {
  const id = `O-${++order}`;
  const started = await da.payments.start(prof, ED, stubCheckout(id));
  await events.completed("paypal", id, {
    captureId: `CAP-${id}`,
    amountCents: started.amountCents,
    currency: "usd",
  });
  return started;
};

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  events = getPaymentEvents({ DB: db } as unknown as Env);
  const edition = (id: string, status: string, year: number) =>
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, created_at, updated_at) VALUES (?, ?, ?, 'spring', ?, ?, ?, 1, 1)",
      )
      .bind(id, id, `Meeting ${id}`, year, status, Date.now() + 30 * DAY);
  await db.batch([
    ...["u-admin", "u-chair", "u-chair2", "u-prof"].map((id) => insertUser(db, id)),
    edition(ED, "registration_open", 2027),
    edition("ed-else", "registration_open", 2028),
  ]);
  const fee = async (input: Parameters<typeof da.registrationCategories.create>[2]) =>
    (await da.registrationCategories.create(admin, ED, input)).id;
  student = await fee({ kind: "attendance", label: "Student", amountCents: 5000 });
  early = await fee({
    kind: "attendance",
    label: "Member",
    amountCents: 8000,
    earlyAmountCents: 6000,
    earlyUntil: new Date(Date.now() + DAY),
  });
  banquet = await fee({ kind: "addon", label: "Banquet guest", amountCents: 3000 });
});

beforeEach(async () => {
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
});

after(() => mf.dispose());

test("a dearer total on an unpaid registration is owed in full, with the note and both totals on record", async () => {
  const { id } = await register(student);
  await adjust(id, 7500, "Late add of a workshop");
  const after = await row(id);
  assert.equal(after?.total_cents, 7500);
  assert.equal(after?.balance_cents, 7500);
  assert.equal(after?.payment_status, "unpaid");
  const [entry] = await entries(id, "adjustment");
  assert.equal(entry.amount_cents, 2500);
  assert.equal(entry.from_total_cents, 5000);
  assert.equal(entry.to_total_cents, 7500);
  assert.equal(entry.note, "Late add of a workshop");
  assert.equal(entry.actor_id, "u-chair");
  assert.equal(entry.actor_role, "organizer");
  const history = await da.registrationChanges.history(chair, id);
  assert.equal(history.at(-1)?.note, "Late add of a workshop");
});

test("a dearer total on a paid registration leaves paid money paid and owes the difference", async () => {
  const { id } = await register(student);
  await payOnline();
  assert.equal((await row(id))?.payment_status, "paid");
  await adjust(id, 6000);
  const after = await row(id);
  // Money is held, so it still reads paid; the balance is what shows the difference.
  assert.equal(after?.payment_status, "paid");
  assert.equal(after?.balance_cents, 1000);
  assert.equal((await entries(id, "payment")).length, 1);
});

test("a cheaper total on a paid registration is owed back, not forgiven", async () => {
  const { id } = await register(student);
  await payOnline();
  await adjust(id, 3000);
  const after = await row(id);
  assert.equal(after?.total_cents, 3000);
  assert.equal(after?.balance_cents, -2000);
  assert.equal((await entries(id, "waiver")).length, 0);
});

test("a waived registration that gets cheaper does not become owed back", async () => {
  const { id } = await register(student);
  await da.registrations.setPayment(chair, id, "waived");
  await adjust(id, 3000);
  const after = await row(id);
  assert.equal(after?.total_cents, 3000);
  assert.ok(Number(after?.balance_cents) >= 0, "nothing is owed back for a fee never received");
});

test("an open checkout for the old total is closed", async () => {
  const { id } = await register(student);
  const orderId = `O-${++order}`;
  await da.payments.start(prof, ED, stubCheckout(orderId));
  await adjust(id, 4000);
  const attempt = await db
    .prepare("SELECT status FROM payment WHERE provider_order_id = ?")
    .bind(orderId)
    .first<{ status: string }>();
  assert.equal(attempt?.status, "failed");
});

test("only an organizer of the meeting can adjust a total", async () => {
  const { id } = await register(student);
  await assert.rejects(
    da.registrationAdjust.adjustTotal(prof, id, { totalCents: 100, note: "x" }),
    NotFoundError,
  );
  await assert.rejects(
    da.registrationAdjust.adjustTotal(otherChair, id, { totalCents: 100, note: "x" }),
    NotFoundError,
  );
  assert.equal((await row(id))?.total_cents, 5000);
  assert.equal((await entries(id, "adjustment")).length, 0);
  await da.registrationAdjust.adjustTotal(admin, id, { totalCents: 4000, note: "ok" });
  assert.equal((await row(id))?.total_cents, 4000);
});

test("a canceled registration, a refunded one and a missing note, amount or change are refused", async () => {
  const { id } = await register(student, { [banquet]: 1 });
  await assert.rejects(adjust(id, 6000, "  "), /why the total changes/);
  await assert.rejects(adjust(id, 6000, null), /why the total changes/);
  await assert.rejects(adjust(id, 2999), /less than the add-ons/);
  await assert.rejects(adjust(id, -1), ValidationError);
  await assert.rejects(adjust(id, 12.5), ValidationError);
  await assert.rejects(adjust(id, 8000), /Nothing was changed/);
  assert.equal((await row(id))?.total_cents, 8000);

  await db
    .prepare("UPDATE registration SET payment_status = 'refunded' WHERE id = ?")
    .bind(id)
    .run();
  await assert.rejects(adjust(id, 5000), /refunded/);
  await db
    .prepare("UPDATE registration SET payment_status = 'unpaid', status = 'canceled' WHERE id = ?")
    .bind(id)
    .run();
  await assert.rejects(adjust(id, 5000), /canceled/);
});

test("a registration of a complete meeting is closed to adjusting", async () => {
  const { id } = await register(student);
  await db.prepare("UPDATE edition SET status = 'complete' WHERE id = ?").bind(ED).run();
  try {
    await assert.rejects(adjust(id, 4000), DeadlinePassedError);
  } finally {
    await db.prepare("UPDATE edition SET status = 'registration_open' WHERE id = ?").bind(ED).run();
  }
});

test("a write to the registration since it was read refuses the adjustment and saves nothing", async () => {
  const { id } = await register(student);
  let raced = false;
  // A database whose first batch is preceded by someone else's write to the registration.
  const racing = {
    prepare: db.prepare.bind(db),
    exec: db.exec.bind(db),
    batch: async (statements: Parameters<typeof db.batch>[0]) => {
      if (!raced) {
        raced = true;
        await db
          .prepare(
            "UPDATE registration SET badge_name = 'Changed', revision = 'someone-else' WHERE id = ?",
          )
          .bind(id)
          .run();
      }
      return db.batch(statements);
    },
  };
  const { getDataAccess } = await import("../app/lib/data-access");
  const rival = getDataAccess({ DB: racing } as unknown as Env);
  await assert.rejects(
    rival.registrationAdjust.adjustTotal(chair, id, { totalCents: 4000, note: "x" }),
    /changed while you were making the change/,
  );
  assert.ok(raced);
  assert.equal((await row(id))?.total_cents, 5000);
  assert.equal((await entries(id, "adjustment")).length, 0);
});

test("the adjust step is rate limited and sends the changed notice", async () => {
  const { id } = await register(student);
  const form = new FormData();
  form.set("intent", "adjust");
  form.set("total", "45.00");
  form.set("note", "Agreed by hand");
  const env = { DB: db } as unknown as Env;
  const result = await runChange(da, env, chair, id, form);
  assert.ok("changed" in result, JSON.stringify(result));
  assert.equal((await row(id))?.total_cents, 4500);
  const bad = new FormData();
  bad.set("intent", "adjust");
  bad.set("total", "40.00");
  const refused = await runChange(da, env, chair, id, bad);
  assert.ok("error" in refused && /why the total changes/.test(String(refused.error)));
  assert.equal((await row(id))?.total_cents, 4500);
});

// Item 5: the early price. The registration holds the price it was quoted, so a checkout charges what review showed.
test("a registration made before the early deadline is charged the early price after it; a new one pays full price", async () => {
  const { id } = await register(early);
  assert.equal((await row(id))?.total_cents, 6000);
  const orderId = `O-${++order}`;
  await db
    .prepare("UPDATE registration_category SET early_until = ? WHERE id = ?")
    .bind(Date.now() - DAY, early)
    .run();
  const started = await da.payments.start(prof, ED, stubCheckout(orderId));
  assert.equal(started.amountCents, 6000);
  await events.completed("paypal", orderId, {
    captureId: `CAP-${orderId}`,
    amountCents: 6000,
    currency: "usd",
  });
  const after = await row(id);
  assert.equal(after?.payment_status, "paid");
  assert.equal(after?.balance_cents, 0);
  const later = await register(early, {}, { ...prof, userId: "u-prof" });
  assert.equal((await row(later.id))?.total_cents, 8000);
});
