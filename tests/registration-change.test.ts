import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  AlreadyExistsError,
  DeadlinePassedError,
  FieldErrors,
  ForbiddenError,
  getPaymentEvents,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import { registrationNotice } from "../app/lib/notify.server";
import { type ReceiptData, receiptKind, renderReceipt } from "../app/lib/receipt-html";
import { insertUser, openTestData, registrationRow, stubCheckout } from "./d1";

// Changing a registration in place: the type and add-ons repriced by the register rules, only the difference in money
// moving, what is owed back flagged for the treasurer, the pay flow charging the balance, the record of each change,
// and handing a registration to another person. No PayPal is called: a checkout is opened with a stub and the
// provider's capture is the data-access call the webhook makes.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let events: ReturnType<typeof getPaymentEvents>;
const ED = "ed-chg";
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: ED }] } as Actor;
const otherChair: Actor = {
  userId: "u-chair2",
  grants: [{ role: "chair", editionId: "ed-else" }],
} as Actor;
const prof: Actor = { userId: "u-prof", grants: [] } as Actor;
const stranger: Actor = { userId: "u-x", grants: [] } as Actor;
const DAY = 86_400_000;
let student = "";
let postdoc = "";
let banquet = "";
let serial = 0;
let order = 0;

const row = (id: string) => registrationRow(db, id);
const listed = async (id: string) =>
  (await da.registrations.listForEdition(admin, ED)).find((r) => r.id === id);
const open = stubCheckout;
const register = (fee: string, addons: Record<string, number> = {}) =>
  da.registrations.register(prof, ED, {
    categoryId: fee,
    firstName: "Pat",
    lastName: "Lee",
    email: `pat${++serial}@example.com`,
    badgeName: "Dr. Pat",
    dietary: "Vegetarian",
    photoOk: true,
    addons,
  });
// Pays everything the professor owes for the meeting online, exactly as the pay flow would.
const payOnline = async () => {
  const id = `O-${++order}`;
  const started = await da.payments.start(prof, ED, open(id));
  const done = await events.completed("paypal", id, {
    captureId: `CAP-${id}`,
    amountCents: started.amountCents,
    currency: "usd",
  });
  return { started, done, orderId: id };
};
const quoteOf = (id: string, categoryId: string, addons: Record<string, number> = {}) =>
  da.registrationChanges.quote(prof, id, { categoryId, addons });
const changeTo = (id: string, categoryId: string, addons: Record<string, number> = {}) =>
  da.registrationChanges.change(prof, id, { categoryId, addons });

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  events = getPaymentEvents({ DB: db } as unknown as Env);
  const user = (id: string) => insertUser(db, id);
  const edition = (id: string, status: string, year: number) =>
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, created_at, updated_at) VALUES (?, ?, ?, 'spring', ?, ?, ?, 1, 1)",
      )
      .bind(id, id, `Meeting ${id}`, year, status, Date.now() + 30 * DAY);
  await db.batch([
    user("u-admin"),
    user("u-chair"),
    user("u-chair2"),
    user("u-prof"),
    user("u-x"),
    edition(ED, "registration_open", 2027),
    edition("ed-else", "registration_open", 2028),
  ]);
  const fee = (label: string, amountCents: number, extra = {}) =>
    da.registrationCategories.create(admin, ED, {
      kind: "attendance",
      label,
      amountCents,
      ...extra,
    });
  student = (await fee("Student", 5000)).id;
  postdoc = (await fee("Postdoc", 9000)).id;
  banquet = (
    await da.registrationCategories.create(admin, ED, {
      kind: "addon",
      label: "Banquet guest",
      amountCents: 3000,
    })
  ).id;
});

// Each test starts with no one registered, so what a checkout charges and what a place count holds are its own.
beforeEach(async () => {
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
});

after(() => mf.dispose());

test("an unpaid registration is just priced again, and the change is on record", async () => {
  const { id } = await register(student);
  const quote = await quoteOf(id, postdoc, { [banquet]: 2 });
  assert.equal(quote.toTotalCents, 9000 + 6000);
  assert.equal(quote.balanceCents, 15000);
  assert.equal(quote.refundDueCents, 0);
  // A quote writes nothing.
  assert.equal((await row(id))?.total_cents, 5000);

  await changeTo(id, postdoc, { [banquet]: 2 });
  const after = await row(id);
  assert.equal(after?.total_cents, 15000);
  assert.equal(after?.category_label, "Postdoc");
  assert.equal(after?.payment_status, "unpaid");
  const items = await db
    .prepare("SELECT quantity, amount_cents FROM registration_item WHERE registration_id = ?")
    .bind(id)
    .all<{ quantity: number; amount_cents: number }>();
  assert.deepEqual(items.results, [{ quantity: 2, amount_cents: 3000 }]);

  const [record] = await da.registrationChanges.history(prof, id);
  assert.equal(record.kind, "adjustment");
  assert.equal(record.actorRole, "registrant");
  assert.equal(record.fromText, "Student");
  assert.equal(record.toText, "Postdoc, 2 × Banquet guest");
  assert.equal(record.fromTotalCents, 5000);
  assert.equal(record.toTotalCents, 15000);
  assert.equal(record.amountCents, 10000);
  assert.ok(record.createdAt.getTime() > 0);
  // Nothing changed is refused.
  await assert.rejects(changeTo(id, postdoc, { [banquet]: 2 }), ValidationError);
  // A type that is not a registration type, and a bad quantity, are refused by field.
  await assert.rejects(changeTo(id, banquet), FieldErrors);
  await assert.rejects(changeTo(id, student, { [banquet]: 99 }), FieldErrors);
});

test("a change is priced as registering is: the early price by date, and a price already agreed to is kept", async () => {
  const early = (
    await da.registrationCategories.create(admin, ED, {
      kind: "attendance",
      label: "Early Bird",
      amountCents: 8000,
      earlyAmountCents: 6000,
      earlyUntil: new Date(Date.now() + 5 * DAY),
    })
  ).id;
  const { id } = await register(student);
  assert.equal((await quoteOf(id, early)).toTotalCents, 6000);
  // After the early date the same change costs the full price.
  assert.equal(
    (await da.registrationChanges.quote(prof, id, { categoryId: early }, Date.now() + 6 * DAY))
      .toTotalCents,
    8000,
  );
  await changeTo(id, early);
  // Keeping the type it was bought at keeps the price, even once the early date has passed.
  const later = Date.now() + 6 * DAY;
  const quote = await da.registrationChanges.quote(
    prof,
    id,
    { categoryId: early, addons: { [banquet]: 1 } },
    later,
  );
  assert.equal(quote.toTotalCents, 6000 + 3000);
  // A type taken out of the list cannot be chosen, but one the registration holds may stay.
  await db.prepare("UPDATE registration_category SET active = 0 WHERE id = ?").bind(early).run();
  assert.equal((await quoteOf(id, early, { [banquet]: 1 })).toTotalCents, 9000);
  await assert.rejects(quoteOf((await register(student)).id, early), FieldErrors);
  await db.prepare("UPDATE registration_category SET active = 1 WHERE id = ?").bind(early).run();
});

test("a type or add-on with no places left refuses a change, and keeping what it holds is never refused", async () => {
  const small = (
    await da.registrationCategories.create(admin, ED, {
      kind: "attendance",
      label: "Limited",
      amountCents: 1000,
      capacity: 1,
    })
  ).id;
  const seat = (
    await da.registrationCategories.create(admin, ED, {
      kind: "addon",
      label: "Workshop seat",
      amountCents: 500,
      capacity: 2,
    })
  ).id;
  const a = await register(student);
  const b = await register(student);
  await changeTo(a.id, small);
  await assert.rejects(
    changeTo(b.id, small),
    (e) => e instanceof ValidationError && /Limited is full/.test(e.message),
  );
  // The one who holds the last place changes something else and keeps it.
  await changeTo(a.id, small, { [seat]: 1 });
  await assert.rejects(changeTo(b.id, student, { [seat]: 3 }), /Workshop seat has 1 place left/);
  await changeTo(b.id, student, { [seat]: 1 });
  // Nothing was written by the refused ones.
  assert.equal((await row(b.id))?.total_cents, 5500);
});

test("paid and dearer: only the difference is owed, the pay flow charges only it, and the payment settles it", async () => {
  const { id } = await register(student);
  await payOnline();
  assert.equal((await row(id))?.payment_status, "paid");

  await changeTo(id, postdoc);
  const changed = await row(id);
  assert.equal(changed?.total_cents, 9000);
  assert.equal(changed?.payment_status, "paid");
  assert.equal(changed?.balance_cents, 4000);
  const view = await listed(id);
  assert.equal(view?.balanceCents, 4000);
  assert.equal(view?.paidCents, 5000);
  assert.equal(view?.refundOwedCents, 0);
  assert.equal(view?.paymentReceived, null);

  const { started, done } = await payOnline();
  assert.equal(started.amountCents, 4000);
  assert.equal(done.outcome, "completed");
  const settled = await row(id);
  assert.equal(settled?.balance_cents, 0);
  assert.equal(settled?.payment_status, "paid");
  assert.equal((await listed(id))?.paidCents, 9000);
  assert.equal((await listed(id))?.balanceCents, 0);
  // The membership the first payment made is still there.
  const member = await db
    .prepare("SELECT count(*) AS n FROM membership WHERE registration_id = ?")
    .bind(id)
    .first<{ n: number }>();
  assert.equal(member?.n, 1);
  // Nothing more is owed, so a second checkout has nothing to charge.
  await assert.rejects(da.payments.start(prof, ED, open("O-none")), /nothing to pay/);
});

test("a balance paid for another amount is recorded, shown as differing, and blocks a new checkout", async () => {
  const { id } = await register(student);
  await payOnline();
  await changeTo(id, postdoc);
  const orderId = `O-${++order}`;
  const started = await da.payments.start(prof, ED, open(orderId));
  assert.equal(started.amountCents, 4000);
  const short = await events.completed("paypal", orderId, {
    captureId: `CAP-${orderId}`,
    amountCents: 3500,
    currency: "usd",
  });
  assert.equal(short.outcome, "mismatch");
  const view = await listed(id);
  assert.deepEqual(view?.paymentReceived, { amountCents: 3500, owedCents: 4000 });
  assert.equal((await row(id))?.balance_cents, 4000);
  await assert.rejects(da.payments.start(prof, ED, open("O-blocked")), /already received/);
  // The organizer's own change is refused too while the money is unsettled.
  await assert.rejects(
    da.registrationChanges.change(admin, id, { categoryId: student }),
    /payment was taken/,
  );
  // Refunded in full in the provider's screens, it clears.
  assert.equal(await events.refunded("paypal", `CAP-${orderId}`, 3500), "refunded");
  assert.equal((await listed(id))?.paymentReceived, null);
  // Settle it so later tests start clean.
  await da.registrations.setStatus(admin, id, "canceled");
});

test("a checkout started for the old total is closed by a change, and cannot take the old amount", async () => {
  const { id } = await register(student);
  const orderId = `O-${++order}`;
  await da.payments.start(prof, ED, open(orderId));
  await changeTo(id, postdoc);
  const closed = await db
    .prepare("SELECT status FROM payment WHERE provider_order_id = ?")
    .bind(orderId)
    .first<{ status: string }>();
  assert.equal(closed?.status, "failed");
  // A capture that still lands is recorded as taken for another amount, not as paying the registration.
  const late = await events.completed("paypal", orderId, {
    captureId: `CAP-${orderId}`,
    amountCents: 5000,
    currency: "usd",
  });
  assert.equal(late.outcome, "mismatch");
  assert.equal((await row(id))?.payment_status, "unpaid");
  await da.registrations.setStatus(admin, id, "canceled");
});

test("a payment in flight, or taken and not shown, holds the change back", async () => {
  const { id } = await register(student);
  const orderId = `O-${++order}`;
  await da.payments.start(prof, ED, open(orderId));
  await da.payments.markPending(
    prof,
    (
      await db
        .prepare("SELECT id FROM payment WHERE provider_order_id = ?")
        .bind(orderId)
        .first<{ id: string }>()
    )?.id ?? "",
  );
  await assert.rejects(
    changeTo(id, postdoc),
    (e) => e instanceof ValidationError && /still being confirmed/.test(e.message),
  );
  await assert.rejects(
    da.registrationChanges.change(admin, id, { categoryId: postdoc }),
    /still being confirmed/,
  );
  assert.equal((await row(id))?.total_cents, 5000);
  // The capture lands: now it is paid and may change.
  await events.completed("paypal", orderId, {
    captureId: `CAP-${orderId}`,
    amountCents: 5000,
    currency: "usd",
  });
  await changeTo(id, postdoc);
  assert.equal((await listed(id))?.balanceCents, 4000);

  // Money behind an unpaid row (a payment completed after a cancel and restore) is also refused.
  const second = await register(student);
  const o2 = `O-${++order}`;
  await da.payments.start(prof, ED, open(o2));
  await da.registrations.setStatus(admin, second.id, "canceled");
  await events.completed("paypal", o2, {
    captureId: `CAP-${o2}`,
    amountCents: 5000,
    currency: "usd",
  });
  await db
    .prepare("UPDATE registration SET status = 'active', payment_status = 'unpaid' WHERE id = ?")
    .bind(second.id)
    .run();
  await assert.rejects(changeTo(second.id, postdoc), /payment was taken/);
});

test("paid and cheaper: the exact amount owed back is flagged, then recorded when the treasurer returns it", async () => {
  const { id } = await register(postdoc, { [banquet]: 1 });
  await payOnline();
  assert.equal((await row(id))?.balance_cents, 0);
  const quote = await quoteOf(id, student);
  assert.equal(quote.refundDueCents, 7000);
  assert.equal(quote.keptCents, 0);
  assert.equal(quote.balanceCents, 0);

  await changeTo(id, student);
  const after = await row(id);
  assert.equal(after?.total_cents, 5000);
  assert.equal(after?.balance_cents, -7000);
  assert.equal(after?.payment_status, "paid");
  const view = await listed(id);
  assert.equal(view?.refundOwedCents, 7000);
  assert.equal(view?.balanceCents, 0);

  // Only an organizer records it; the registrant cannot.
  await assert.rejects(da.registrations.recordRefund(prof, id, 7000), ForbiddenError);
  await assert.rejects(da.registrations.recordRefund(chair, id, 0), ValidationError);
  await assert.rejects(da.registrations.recordRefund(chair, id, 13000), ValidationError);
  // Part of it first, as a treasurer may send it in two goes: the rest stays flagged.
  await da.registrations.recordRefund(chair, id, 3000);
  assert.equal((await listed(id))?.refundOwedCents, 4000);
  await da.registrations.recordRefund(chair, id, 4000);
  const settled = await row(id);
  assert.equal(settled?.balance_cents, 0);
  assert.equal((await listed(id))?.refundOwedCents, 0);
  assert.equal((await listed(id))?.paidCents, 5000);
  const kinds = (await da.registrationChanges.history(chair, id)).map((c) => c.kind);
  assert.deepEqual(kinds, ["adjustment", "refund", "refund"]);
});

test("after the refund date nothing is owed back, and the page says so before it is confirmed", async () => {
  const { id } = await register(postdoc);
  await payOnline();
  await db
    .prepare("UPDATE registration SET no_refund_after = ? WHERE id = ?")
    .bind(Date.now() - 2 * DAY, id)
    .run();
  const quote = await quoteOf(id, student);
  assert.equal(quote.refundDueCents, 0);
  assert.equal(quote.keptCents, 4000);
  assert.ok(quote.noRefundAfter);
  await changeTo(id, student);
  const after = await row(id);
  assert.equal(after?.balance_cents, 0);
  assert.equal((await listed(id))?.refundOwedCents, 0);
  assert.equal((await listed(id))?.keptCents, 4000);
  // What the branch kept is not credited to a later increase: the whole difference is asked for again.
  assert.equal((await quoteOf(id, postdoc)).balanceCents, 4000);

  // Before the date, the whole difference is owed.
  const early = await register(postdoc);
  await payOnline();
  await db
    .prepare("UPDATE registration SET no_refund_after = ? WHERE id = ?")
    .bind(Date.now() + 2 * DAY, early.id)
    .run();
  assert.equal((await quoteOf(early.id, student)).refundDueCents, 4000);
});

test("a webhook refund of a balance payment leaves the registration paid by the first payment", async () => {
  const { id } = await register(student);
  await payOnline();
  await changeTo(id, postdoc);
  const { orderId } = await payOnline();
  assert.equal((await row(id))?.balance_cents, 0);
  assert.equal(await events.refunded("paypal", `CAP-${orderId}`, 4000), "refunded");
  const after = await row(id);
  assert.equal(after?.payment_status, "paid");
  assert.equal(after?.balance_cents, 4000);
  assert.equal((await listed(id))?.balanceCents, 4000);
});

test("who may change: the registrant while registration is open, organizers of the meeting until it is complete", async () => {
  const { id } = await register(student);
  await assert.rejects(
    da.registrationChanges.change(stranger, id, { categoryId: postdoc }),
    NotFoundError,
  );
  await assert.rejects(
    da.registrationChanges.change(otherChair, id, { categoryId: postdoc }),
    NotFoundError,
  );
  await assert.rejects(da.registrationChanges.options(stranger, id), NotFoundError);
  await assert.rejects(da.registrationChanges.history(stranger, id), NotFoundError);
  await assert.rejects(
    da.registrationChanges.handOver(stranger, id, {
      firstName: "A",
      lastName: "B",
      email: "ab@example.com",
    }),
    NotFoundError,
  );

  // The registration window shut: the registrant is refused, an organizer is not.
  await db
    .prepare("UPDATE edition SET registration_closes_at = ? WHERE id = ?")
    .bind(Date.now() - DAY, ED)
    .run();
  await assert.rejects(changeTo(id, postdoc), DeadlinePassedError);
  await da.registrationChanges.change(chair, id, { categoryId: postdoc });
  assert.equal((await row(id))?.total_cents, 9000);
  assert.equal((await da.registrationChanges.history(prof, id))[0].actorRole, "organizer");
  await db.prepare("UPDATE edition SET registration_closes_at = NULL WHERE id = ?").bind(ED).run();

  // A canceled registration cannot be changed; a complete meeting's cannot either.
  await da.registrations.setStatus(admin, id, "canceled");
  await assert.rejects(
    da.registrationChanges.change(chair, id, { categoryId: student }),
    ValidationError,
  );
  await da.registrations.setStatus(admin, id, "active");
  await db.prepare("UPDATE edition SET status = 'complete' WHERE id = ?").bind(ED).run();
  await assert.rejects(
    da.registrationChanges.change(chair, id, { categoryId: student }),
    DeadlinePassedError,
  );
  await db.prepare("UPDATE edition SET status = 'registration_open' WHERE id = ?").bind(ED).run();
});

test("handing a registration over clears the first person's answers and moves the membership with the address", async () => {
  const { id } = await register(student, { [banquet]: 1 });
  await payOnline();
  await db
    .prepare(
      "UPDATE registration SET emergency_contact = 'Mom', access_needs = 'Ramp', institution = 'Old U' WHERE id = ?",
    )
    .bind(id)
    .run();
  await db
    .prepare(
      "UPDATE registration SET check_in_code = 'ABCDEFGHJK', badge_printed_at = 1 WHERE id = ?",
    )
    .bind(id)
    .run();
  const before = await db
    .prepare("SELECT person_id FROM membership WHERE registration_id = ?")
    .bind(id)
    .first<{ person_id: string }>();
  assert.ok(before?.person_id);

  await da.registrationChanges.handOver(prof, id, {
    firstName: " Sam ",
    lastName: "Rivera",
    email: "Sam.Rivera@Example.com",
    institution: "New U",
  });
  const after = await row(id);
  assert.equal(after?.first_name, "Sam");
  assert.equal(after?.email, "sam.rivera@example.com");
  assert.equal(after?.institution, "New U");
  for (const column of [
    "badge_name",
    "dietary",
    "access_needs",
    "emergency_contact",
    "check_in_code",
    "badge_printed_at",
  ]) {
    assert.equal(after?.[column], null, column);
  }
  assert.equal(after?.photo_ok, 0);
  // No money moved.
  assert.equal(after?.total_cents, 8000);
  assert.equal(after?.balance_cents, 0);
  assert.equal(after?.payment_status, "paid");
  // The address was typed by the professor, not proved by them: no person on file is joined, so a new record is made
  // for the new person, and the membership follows it.
  const now = await db
    .prepare("SELECT person_id FROM membership WHERE registration_id = ?")
    .bind(id)
    .first<{ person_id: string }>();
  assert.ok(now?.person_id);
  assert.notEqual(now?.person_id, before?.person_id);
  assert.equal((await row(id))?.person_id, now?.person_id);
  const filed = await db
    .prepare(
      "SELECT p.display_name AS name FROM person_email e JOIN person p ON p.id = e.person_id WHERE e.email = 'sam.rivera@example.com'",
    )
    .first<{ name: string }>();
  assert.equal(filed?.name, "Sam Rivera");

  const [record] = await da.registrationChanges.history(prof, id);
  assert.equal(record.kind, "transfer");
  assert.equal(record.amountCents, 0);
  assert.match(record.fromText ?? "", /Pat Lee \(pat\d+@example\.com\)/);
  assert.equal(record.toText, "Sam Rivera (sam.rivera@example.com)");
  assert.equal(record.toTotalCents, 8000);
});

test("a hand-over to an address the account owns links the person on file, and refuses what is taken or unchanged", async () => {
  await db.batch([
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-prof', 'Prof Known', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, created_at) VALUES ('pe-prof', 'p-prof', 'u-prof@example.com', 1)",
    ),
  ]);
  const { id } = await register(student);
  await payOnline();
  await da.registrationChanges.handOver(prof, id, {
    firstName: "Prof",
    lastName: "Known",
    email: "u-prof@example.com",
  });
  assert.equal((await row(id))?.person_id, "p-prof");
  const member = await db
    .prepare("SELECT person_id FROM membership WHERE registration_id = ?")
    .bind(id)
    .first<{ person_id: string }>();
  assert.equal(member?.person_id, "p-prof");

  const other = await register(student);
  await assert.rejects(
    da.registrationChanges.handOver(prof, other.id, {
      firstName: "A",
      lastName: "B",
      email: "u-prof@example.com",
    }),
    AlreadyExistsError,
  );
  const e = (await row(other.id))?.email as string;
  await assert.rejects(
    da.registrationChanges.handOver(prof, other.id, {
      firstName: "Pat",
      lastName: "Lee",
      email: e,
    }),
    /Nothing was changed/,
  );
  await assert.rejects(
    da.registrationChanges.handOver(prof, other.id, {
      firstName: "",
      lastName: "B",
      email: "nope",
    }),
    FieldErrors,
  );
  // A canceled registration's address is not taken over by a hand-over.
  await da.registrations.setStatus(admin, id, "canceled");
  await assert.rejects(
    da.registrationChanges.handOver(prof, other.id, {
      firstName: "A",
      lastName: "B",
      email: "u-prof@example.com",
    }),
    /That email cannot be used for this registration/,
  );
  // Someone checked in is not handed over until the check-in is undone.
  await da.registrations.checkIn(admin, ED, other.id, true);
  await assert.rejects(
    da.registrationChanges.handOver(chair, other.id, {
      firstName: "A",
      lastName: "B",
      email: "new@example.com",
    }),
    /checked in/,
  );
});

test("the notice says the new type and total, and the balance, the amount owed back, or that nothing is refunded", () => {
  const base = {
    firstName: "Pat",
    lastName: "Lee",
    categoryLabel: "Postdoc",
    totalCents: 9000,
    currency: "usd",
    paymentStatus: "paid" as const,
    balanceCents: 4000,
    keptCents: 0,
    change: { kind: "adjustment" as const, fromText: "Student", toText: "Postdoc" },
    noRefundAfter: null,
    meetingName: "Spring 2027",
    meetingSlug: "spring-2027",
    origin: "https://txasm.org",
  };
  const owes = registrationNotice("changed", base);
  assert.match(owes.subject, /Registration changed for Spring 2027/);
  assert.match(owes.text, /changed to Postdoc/);
  assert.match(owes.text, /New total: \$90\.00/);
  assert.match(owes.text, /Balance due: \$40\.00/);
  assert.match(owes.text, /\/meetings\/spring-2027\/register/);

  const back = registrationNotice("changed", {
    ...base,
    totalCents: 3000,
    balanceCents: -2000,
  });
  assert.match(back.text, /owed back to you: \$20\.00/);
  assert.doesNotMatch(back.text, /Balance due/);

  const kept = registrationNotice("changed", {
    ...base,
    totalCents: 3000,
    balanceCents: 0,
    keptCents: 2000,
    noRefundAfter: new Date(Date.UTC(2027, 2, 6, 18)),
  });
  assert.match(kept.text, /Nothing is refunded for the difference of \$20\.00/);

  const person = registrationNotice("changed", {
    ...base,
    change: {
      kind: "transfer" as const,
      fromText: "Pat Lee (a@x.org)",
      toText: "Sam Rivera (b@x.org)",
    },
  });
  assert.match(person.text, /handed over/);
  assert.match(person.text, /No money moved/);
});

test("the receipt shows the true state: total, paid so far, balance due or amount owed back", () => {
  const reg = {
    id: "r1234567",
    firstName: "Pat",
    lastName: "Lee",
    email: "p@example.com",
    institution: null,
    categoryLabel: "Postdoc",
    items: [],
    totalCents: 9000,
    balanceCents: 4000 as number | null,
    paymentsCents: 5000,
    receivedCents: 5000,
    refundOwedCents: 0,
    waivedCents: 0,
    keptCents: 0,
    currency: "usd",
    status: "active" as const,
    paymentStatus: "paid" as const,
    paymentMethod: "paypal" as const,
    paymentRef: "CAP-1",
    paidAt: new Date(),
    createdAt: new Date(),
    noRefundAfter: null,
  };
  const page = (over: Partial<ReceiptData["registration"]>) =>
    renderReceipt({
      organization: "The Branch",
      contactEmail: null,
      meeting: "Spring 2027",
      meetingDates: null,
      paymentInstructions: "Mail a check.",
      registration: { ...reg, ...over },
    });
  assert.equal(receiptKind(reg), "balance");
  const balance = page({});
  assert.match(balance, /<h1>Invoice<\/h1>/);
  assert.match(balance, /<td>Paid so far<\/td><td class="amount">\$50\.00<\/td>/);
  assert.match(balance, /<td>Balance due<\/td><td class="amount">\$40\.00<\/td>/);
  assert.match(balance, /Mail a check/);

  const back = page({ totalCents: 3000, balanceCents: -2000, refundOwedCents: 2000 });
  assert.match(back, /<h1>Receipt<\/h1>/);
  assert.match(back, /<td>Owed back to you<\/td><td class="amount">\$20\.00<\/td>/);
  assert.doesNotMatch(back, /Balance due/);

  // Refunded: what was paid and returned, whatever the price became since.
  const refunded = page({ paymentStatus: "refunded", totalCents: 3000, receivedCents: 0 });
  assert.match(refunded, /<td>Total paid<\/td><td class="amount">\$50\.00<\/td>/);
  assert.match(refunded, /<td>Refunded<\/td><td class="amount">\$50\.00<\/td>/);

  // An invoice asks for what is still owed: a waived price that went up owes only the difference.
  const invoice = page({
    paymentStatus: "unpaid",
    waivedCents: 5000,
    paymentsCents: 0,
    receivedCents: 0,
  });
  assert.match(invoice, /<td>Waived<\/td><td class="amount">\$50\.00<\/td>/);
  assert.match(invoice, /<td>Total due<\/td><td class="amount">\$40\.00<\/td>/);

  const kept = page({ totalCents: 3000, balanceCents: 0, keptCents: 2000 });
  assert.match(kept, /<td>Paid, not refunded<\/td><td class="amount">\$20\.00<\/td>/);

  // Paid in full, with nothing changed: the receipt it always was.
  const plain = page({ totalCents: 5000, balanceCents: null });
  assert.match(plain, /<td>Total paid<\/td><td class="amount">\$50\.00<\/td>/);
  assert.equal(receiptKind({ ...reg, totalCents: 5000, balanceCents: null }), "paid");
});

test("a refund date that passes between the review and the confirmation asks again", async () => {
  const { id } = await register(postdoc);
  await payOnline();
  const quote = await quoteOf(id, student);
  assert.equal(quote.keptCents, 0);
  await db
    .prepare("UPDATE registration SET no_refund_after = ? WHERE id = ?")
    .bind(Date.now() - 2 * DAY, id)
    .run();
  const confirm = (kept: number) =>
    da.registrationChanges.change(
      prof,
      id,
      { categoryId: student },
      Date.now(),
      quote.toTotalCents,
      kept,
    );
  await assert.rejects(confirm(0), /price changed/);
  assert.equal((await row(id))?.total_cents, 9000);
  await confirm(4000);
  assert.equal((await row(id))?.total_cents, 5000);
});
