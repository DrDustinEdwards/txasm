import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/d1";
import type { Miniflare } from "miniflare";
import * as schema from "../app/db/schema";
import {
  type Actor,
  AlreadyExistsError,
  getNotices,
  getPaymentEvents,
  PaymentBusyError,
} from "../app/lib/data-access";
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { entryWrites, guardedUpdate } from "../app/lib/data-access/registration-ledger";
import { finishCheckout } from "../app/lib/payments/checkout.server";
import { insertUser, openTestData, registrationRow, stubCheckout } from "./d1";

// The second review of the registration ledger: money on a registration canceled before its capture landed, whose
// certificate, retake and mail it is once handed over, the conditional SQL that keeps a backfill beside the app safe,
// refund totals written by the database, a payment that cannot be recorded yet, and addresses stored in any case.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let events: ReturnType<typeof getPaymentEvents>;
const ED = "ed-fol";
const admin = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chair = { userId: "u-chair", grants: [{ role: "chair", editionId: ED }] } as Actor;
let fee = "";
let n = 0;

const row = (id: string) => registrationRow(db, id);
const listed = async (id: string) =>
  (await da.registrations.listForEdition(admin, ED)).find((r) => r.id === id);
const kinds = async (id: string, kind: string) => {
  const found = await db
    .prepare(
      "SELECT amount_cents AS cents FROM registration_entry WHERE registration_id = ?1 AND kind = ?2",
    )
    .bind(id, kind)
    .all<{ cents: number }>();
  return found.results.map((r: { cents: number }) => r.cents);
};
// An account with its own address, and a registration it makes for that address or another.
const account = async (label = "acct") => {
  const id = `u-${label}${++n}`;
  const email = `${label}${n}@example.com`;
  await insertUser(db, id, email).run();
  const actor = { userId: id, grants: [] } as Actor;
  const make = (forEmail = email, extra: Record<string, unknown> = {}) =>
    da.registrations.register(actor, ED, {
      categoryId: fee,
      firstName: "Pat",
      lastName: "Lee",
      email: forEmail,
      photoOk: true,
      ...extra,
    });
  const handTo = (registrationId: string, toEmail: string) =>
    da.registrationChanges.handOver(actor, registrationId, {
      firstName: "Nia",
      lastName: "Newcomer",
      email: toEmail,
    });
  return { actor, email, make, handTo };
};
let order = 0;
const pay = async (actor: Actor) => {
  const orderId = `F-${++order}`;
  const started = await da.payments.start(actor, ED, stubCheckout(orderId));
  await events.completed("paypal", orderId, {
    captureId: `CAP-${orderId}`,
    amountCents: started.amountCents,
    currency: "usd",
  });
  return { orderId, captureId: `CAP-${orderId}` };
};
const payment = (captureId: string) =>
  db
    .prepare("SELECT * FROM payment WHERE provider_capture_id = ?")
    .bind(captureId)
    .first<Record<string, unknown>>();
const legacy = (id: string) =>
  db.batch([
    db.prepare("DELETE FROM registration_entry WHERE registration_id = ?").bind(id),
    db.prepare("UPDATE registration SET balance_cents = NULL WHERE id = ?").bind(id),
  ]);

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  events = getPaymentEvents({ DB: db } as unknown as Env);
  await db.batch([
    insertUser(db, "u-admin"),
    insertUser(db, "u-chair"),
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, created_at, updated_at) VALUES (?1, ?1, 'Follow-up', 'fall', 2027, 'registration_open', ?2, 1, 1)",
      )
      .bind(ED, Date.now() + 30 * 86_400_000),
  ]);
  fee = (
    await da.registrationCategories.create(admin, ED, {
      kind: "attendance",
      label: "Student",
      amountCents: 5000,
    })
  ).id;
});

beforeEach(async () => {
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
});

after(() => mf.dispose());

// A registration canceled while its checkout was open, whose capture lands afterwards.
const landedAfterCancel = async () => {
  const { actor, make } = await account();
  const { id } = await make();
  const orderId = `F-${++order}`;
  await da.payments.start(actor, ED, stubCheckout(orderId));
  await da.registrations.setStatus(admin, id, "canceled");
  const captureId = `CAP-${orderId}`;
  await events.completed("paypal", orderId, { captureId, amountCents: 5000, currency: "usd" });
  return { id, captureId };
};

// 1
test("a whole refund of a capture that landed after the cancel clears what is owed back, and a second refund is refused", async () => {
  const { id, captureId } = await landedAfterCancel();
  assert.equal((await listed(id))?.refundOwedCents, 5000);
  assert.equal(await events.refunded("paypal", captureId, 5000), "refunded");
  assert.equal((await listed(id))?.refundOwedCents, 0);
  assert.deepEqual(await kinds(id, "refund"), [5000]);
  await assert.rejects(da.registrations.recordRefund(chair, id, 5000), /more than/);
});

test("a part refund of a capture that landed after the cancel is assigned to it by amount", async () => {
  const { id, captureId } = await landedAfterCancel();
  await events.refunded("paypal", captureId, 2000);
  assert.equal((await listed(id))?.refundNotAssignedCents, 2000);
  await da.registrations.recordRefund(chair, id, 2000);
  const shown = await listed(id);
  assert.equal(shown?.refundNotAssignedCents, 0);
  assert.equal(shown?.refundOwedCents, 3000);
});

// 2
test("once control passes, the certificate of attendance is the new person's, not the one who made it", async () => {
  const maker = await account("maker");
  const person = await account("person");
  const { id } = await maker.make();
  await da.certificates.save(chair, ED, {
    presentationHeading: "",
    presentationText: "",
    awardHeading: "",
    awardText: "",
    attendanceHeading: "Certificate of Attendance",
    attendanceText: "{name} attended {meeting}.",
    signer1Name: "",
    signer1Title: "",
    signer2Name: "",
    signer2Title: "",
    released: true,
  });
  await maker.handTo(id, person.email);
  await da.registrations.checkIn(admin, ED, id, true);
  // It is offered once the meeting has started, for a registration that is paid.
  await da.registrations.markPaid(admin, id, { method: "check" });
  await db
    .prepare("UPDATE edition SET meeting_starts_at = ? WHERE id = ?")
    .bind(Date.now() - 1000, ED)
    .run();
  assert.equal(
    (await da.certificates.mine(person.actor)).some((c) => c.key === id),
    true,
  );
  assert.equal(
    (await da.certificates.mine(maker.actor)).some((c) => c.key === id),
    false,
  );
  await assert.rejects(da.certificates.forPrint(maker.actor, ED, "attendance", id));
  assert.equal(
    (await da.certificates.forPrint(person.actor, ED, "attendance", id)).recipients.length,
    1,
  );
});

// 3
test("a canceled unpaid row is retaken by whoever controls it, and by no one else", async () => {
  const maker = await account("maker");
  const person = await account("person");
  const stranger = await account("stranger");
  const { id } = await maker.make();
  await maker.handTo(id, person.email);
  await da.registrations.cancelMine(person.actor, id);
  // The one who handed it over no longer controls it, so cannot overwrite it; nor can a stranger.
  await assert.rejects(maker.make(person.email, { firstName: "Mal" }), AlreadyExistsError);
  await assert.rejects(stranger.make(person.email, { firstName: "Sid" }), AlreadyExistsError);
  assert.equal((await row(id))?.first_name, "Nia");
  // The person it was handed to retakes it, and it is theirs outright.
  await person.make(person.email, { firstName: "Nia", lastName: "Again" });
  const back = await row(id);
  assert.equal(back?.status, "active");
  assert.equal(back?.registered_by_id, person.actor.userId);
  assert.equal(back?.held_by_attendee, 0);
  assert.equal(back?.last_name, "Again");
});

test("an organizer who takes over a canceled row for someone else makes it theirs, with nothing held", async () => {
  const maker = await account("maker");
  const person = await account("person");
  const { id } = await maker.make();
  await maker.handTo(id, person.email);
  await da.registrations.cancelMine(person.actor, id);
  await da.registrations.register(chair, ED, {
    categoryId: fee,
    firstName: "Cy",
    lastName: "Chair",
    email: person.email,
    photoOk: true,
  });
  const taken = await row(id);
  assert.equal(taken?.registered_by_id, chair.userId);
  assert.equal(taken?.held_by_attendee, 0);
  assert.equal(taken?.first_name, "Cy");
});

// 4
test("mail about a handed-over registration goes to the person it passed to; mail about money goes to who paid", async () => {
  const maker = await account("maker");
  const person = await account("person");
  const { id } = await maker.make();
  const { captureId } = await pay(maker.actor);
  const notices = getNotices({ DB: db } as unknown as Env);
  assert.equal((await notices.registration(id))?.email, maker.email);
  await maker.handTo(id, person.email);
  const after = await notices.registration(id);
  assert.equal(after?.email, person.email);
  assert.equal(after?.name, "Nia Newcomer");
  const paid = await payment(captureId);
  assert.equal((await notices.payment(String(paid?.id)))?.email, maker.email);
  // Handed to someone it was not registered for by themself: the one who made it keeps the mail.
  const other = await account("other");
  const kept = await maker.make(`someone${n}@example.com`);
  await maker.handTo(kept.id, other.email);
  assert.equal((await notices.registration(kept.id))?.email, maker.email);
});

// 5
const backfill = () =>
  readFileSync(new URL("../scripts/backfill-registration-entries.sql", import.meta.url), "utf8")
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

test("an app write that carries a payment entry between backfill statements leaves one charge", async () => {
  const { make } = await account();
  const { id } = await make();
  await legacy(id);
  const statements = backfill();
  await db.prepare(statements[0]).run();
  await da.registrations.markPaid(chair, id, { method: "check", ref: "11" });
  for (const statement of statements.slice(1)) await db.prepare(statement).run();
  assert.deepEqual(await kinds(id, "charge"), [5000]);
  assert.deepEqual(await kinds(id, "payment"), [-5000]);
  assert.equal((await row(id))?.balance_cents, 0);
});

test("a change on a pre-ledger row between backfill statements leaves one charge and one payment", async () => {
  const { actor, make } = await account();
  const { id } = await make();
  await da.registrations.markPaid(chair, id, { method: "check", ref: "12" });
  await legacy(id);
  const statements = backfill();
  await db.prepare(statements[0]).run();
  await db.prepare(statements[1]).run();
  const dearer = (
    await da.registrationCategories.create(admin, ED, {
      kind: "attendance",
      label: `Dearer ${n}`,
      amountCents: 8000,
    })
  ).id;
  await da.registrationChanges.change(actor, id, { categoryId: dearer, addons: {} });
  for (const statement of statements.slice(2)) await db.prepare(statement).run();
  assert.deepEqual(await kinds(id, "charge"), [5000]);
  assert.deepEqual(await kinds(id, "payment"), [-5000]);
  assert.deepEqual(await kinds(id, "adjustment"), [3000]);
  assert.equal((await row(id))?.balance_cents, 3000);
});

test("the implied entries of a pre-ledger row are written once however often the insert runs", async () => {
  const { make } = await account();
  const { id } = await make();
  await da.registrations.markPaid(chair, id, { method: "check", ref: "13" });
  await legacy(id);
  const stale = (await db
    .prepare("SELECT * FROM registration WHERE id = ?")
    .bind(id)
    .first()) as never;
  const live = drizzle(db, { schema });
  const asRow = await live.query.registration.findFirst({
    where: (r, { eq }) => eq(r.id, id),
  });
  assert.ok(asRow && stale);
  await runBatch(live, entryWrites(live, asRow, []) as never);
  await runBatch(live, entryWrites(live, asRow, []) as never);
  assert.deepEqual(await kinds(id, "charge"), [5000]);
  assert.deepEqual(await kinds(id, "payment"), [-5000]);
});

test("an implied entry is never written to a row that already has a ledger of its own", async () => {
  const { make } = await account();
  const { id } = await make();
  await da.registrations.markPaid(chair, id, { method: "check", ref: "14" });
  const live = drizzle(db, { schema });
  const snapshot = await live.query.registration.findFirst({
    where: (r, { eq }) => eq(r.id, id),
  });
  assert.ok(snapshot);
  // A reader that saw the row before the ledger took it over still holds it as pre-ledger and paid.
  const staleRow = { ...snapshot, balanceCents: null };
  await db
    .prepare("DELETE FROM registration_entry WHERE registration_id = ? AND kind = 'payment'")
    .bind(id)
    .run();
  await db.prepare("UPDATE registration SET balance_cents = 5000 WHERE id = ?").bind(id).run();
  await runBatch(live, entryWrites(live, staleRow, []) as never);
  assert.deepEqual(await kinds(id, "payment"), []);
});

// 6
test("a whole-capture refund leaves the payment holding what was captured, even over a larger figure written earlier", async () => {
  const { make, actor } = await account();
  await make();
  const { captureId } = await pay(actor);
  await db
    .prepare("UPDATE payment SET refunded_cents = 5500 WHERE provider_capture_id = ?")
    .bind(captureId)
    .run();
  assert.equal(await events.refunded("paypal", captureId, 5000), "refunded");
  // Nothing refunded is held above the capture.
  assert.equal((await payment(captureId))?.refunded_cents, 5000);
});

test("refund totals delivered at the same moment leave the largest", async () => {
  const captures: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const { make, actor } = await account();
    await make();
    captures.push((await pay(actor)).captureId);
  }
  await Promise.all(
    captures.flatMap((captureId, i) => [
      events.refunded("paypal", captureId, 3000, {
        id: `RA${i}`,
        amountCents: 3000,
        cumulative: true,
      }),
      events.refunded("paypal", captureId, 2000, {
        id: `RB${i}`,
        amountCents: 2000,
        cumulative: true,
      }),
    ]),
  );
  for (const captureId of captures) assert.equal((await payment(captureId))?.refunded_cents, 3000);
});

// 8
test("two writers in the same millisecond cannot both write a registration", async () => {
  const { make } = await account();
  const { id } = await make();
  const live = drizzle(db, { schema });
  const read = await live.query.registration.findFirst({ where: (r, { eq }) => eq(r.id, id) });
  assert.ok(read);
  // The first writer's write is stamped with the very time the row already carries, as a same-millisecond write is.
  await db
    .prepare("UPDATE registration SET revision = 'someone-else', updated_at = ? WHERE id = ?")
    .bind(read.updatedAt.getTime(), id)
    .run();
  await assert.rejects(runBatch(live, guardedUpdate(live, read, { dietary: "late" }) as never));
  assert.notEqual((await row(id))?.dietary, "late");
});

test("a payment that cannot be recorded in its passes is shown to the payer as being confirmed", async () => {
  const { actor, make } = await account();
  const { id } = await make();
  const orderId = `F-${++order}`;
  const started = await da.payments.start(actor, ED, stubCheckout(orderId));
  // Every pass finds the registration changed under it: a trigger that changes it again whenever a pass writes.
  await db.exec(
    "CREATE TRIGGER busy_registration BEFORE UPDATE OF payment_status ON registration BEGIN UPDATE registration SET status = NULL WHERE id = NEW.id; END",
  );
  try {
    const provider = {
      id: "paypal",
      capture: async () => ({
        status: "completed" as const,
        captureId: `CAP-${orderId}`,
        amountCents: 5000,
        currency: "usd",
      }),
    };
    const paymentId = String(
      (
        await db
          .prepare("SELECT id FROM payment WHERE provider_order_id = ?")
          .bind(orderId)
          .first<{ id: string }>()
      )?.id,
    );
    const outcome = await finishCheckout(da, provider as never, actor, paymentId, false);
    assert.equal(outcome, "pending");
    assert.equal(
      (
        await db
          .prepare("SELECT status FROM payment WHERE id = ?")
          .bind(paymentId)
          .first<{ status: string }>()
      )?.status,
      "pending",
    );
    assert.ok(started && id);
  } finally {
    await db.exec("DROP TRIGGER busy_registration");
  }
  assert.ok(new PaymentBusyError("x") instanceof Error);
});

// 10
test("a registration stored with capitals in its address is still its owner's", async () => {
  const maker = await account("maker");
  const person = await account("person");
  const { id } = await maker.make();
  await maker.handTo(id, person.email);
  await db.prepare("UPDATE registration SET email = upper(email) WHERE id = ?").bind(id).run();
  assert.equal(
    (await da.registrations.listMine(person.actor, ED)).some((r) => r.id === id),
    true,
  );
  assert.equal((await da.registrationChanges.options(person.actor, id)).registration.id, id);
  assert.equal(
    (await da.registrations.listMine(maker.actor, ED)).some((r) => r.id === id),
    false,
  );
  assert.equal(
    (await da.registrationOwn.handedOver(maker.actor)).some((r) => r.id === id),
    true,
  );
});

test("an account with more than 80 proved addresses still controls the one handed to it", async () => {
  const maker = await account("maker");
  const person = await account("person");
  const { id } = await maker.make();
  await maker.handTo(id, `zz-last${n}@example.com`);
  await db.batch([
    db
      .prepare(
        "INSERT INTO person (id, display_name, created_at, updated_at) VALUES (?1, 'Many', 1, 1)",
      )
      .bind(`p-many${n}`),
    db
      .prepare(
        "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES (?1, ?2, ?3, 'account', 1, 1)",
      )
      .bind(`pe-own${n}`, `p-many${n}`, person.email),
    ...Array.from({ length: 120 }, (_, i) =>
      db
        .prepare(
          "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES (?1, ?2, ?3, 'account', 1, 1)",
        )
        .bind(
          `pe-m${n}-${i}`,
          `p-many${n}`,
          i === 119 ? `zz-last${n}@example.com` : `many${n}-${i}@example.com`,
        ),
    ),
  ]);
  assert.equal(
    (await da.registrations.listMine(person.actor, ED)).some((r) => r.id === id),
    true,
  );
  assert.equal((await da.registrationChanges.options(person.actor, id)).registration.id, id);
});

// 11
test("a refund that was not owed back shows as forgiven in the list and in the history", async () => {
  const { actor, make } = await account();
  const { id } = await make();
  const { captureId } = await pay(actor);
  await events.refunded("paypal", captureId, 2000, {
    id: `RF${n}`,
    amountCents: 2000,
    cumulative: false,
  });
  await da.registrations.recordRefund(chair, id, 2000);
  assert.equal((await listed(id))?.refundWaivedCents, 2000);
  const history = await da.registrationChanges.history(chair, id);
  assert.ok(history.some((h) => h.kind === "waiver" && h.amountCents === -2000));
});

// 9
test("a chair who made the registration themself uses the registrant page, and one who did not is sent to the meeting's", async () => {
  const own = await da.registrations.register(chair, ED, {
    categoryId: fee,
    firstName: "Cy",
    lastName: "Chair",
    email: "chair-self@example.com",
    photoOk: true,
  });
  assert.equal((await da.registrationChanges.options(chair, own.id)).mine, true);
  const { make } = await account();
  const other = await make();
  const seen = await da.registrationChanges.options(chair, other.id);
  assert.equal(seen.mine, false);
  assert.equal(seen.by, "organizer");
});
