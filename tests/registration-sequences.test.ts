import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, getDataAccess, getPaymentEvents } from "../app/lib/data-access";
import { changeLine } from "../app/lib/registration-lines";
import { registrationNeeds } from "../app/lib/registration-needs";
import { summarizeRegistrations } from "../app/lib/registration-summary";
import { insertUser, openTestData, registrationRow, stubCheckout } from "./d1";
import "./route-harness";

// Money and places through sequences that are rare one by one: a refund and then a restore, a cancel after the refund
// date, two payments for one registration, a canceled registration taken up again.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let events: ReturnType<typeof getPaymentEvents>;
const ED = "ed-seq";
const DAY = 86_400_000;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: ED }] } as Actor;
const admin: Actor = { userId: "u-chair", grants: [{ role: "admin", editionId: null }] } as Actor;
const prof: Actor = { userId: "u-prof", grants: [] } as Actor;
const fees: Record<"student" | "postdoc" | "small" | "dinner", string> = {
  student: "",
  postdoc: "",
  small: "",
  dinner: "",
};
let serial = 0;

const row = (id: string) => registrationRow(db, id);
const listed = async (id: string) =>
  (await da.registrations.listForEdition(chair, ED)).find((r) => r.id === id)!;
const register = (fee: string, email = `pat${++serial}@example.com`, addons = {}) =>
  da.registrations.register(prof, ED, {
    categoryId: fee,
    firstName: "Pat",
    lastName: "Lee",
    email,
    photoOk: false,
    addons,
  });
const payOnline = async () => {
  const orderId = `S-${++serial}`;
  const started = await da.payments.start(prof, ED, stubCheckout(orderId));
  const captureId = `CAP-${orderId}`;
  await events.completed("paypal", orderId, {
    captureId,
    amountCents: started.amountCents,
    currency: "usd",
  });
  return { captureId, paymentId: started.id };
};
const paymentOf = async (paymentId: string) =>
  (await da.paymentList.list(chair, ED)).find((p) => p.id === paymentId)!;
/** The data layer, with one other write landing just before its first batch. */
const beforeWrite = (first: () => Promise<unknown>) => {
  let done = false;
  const batch = async (statements: D1PreparedStatement[]) => {
    if (!done) {
      done = true;
      await first();
    }
    return db.batch(statements as never);
  };
  const raced = { prepare: (sql: string) => db.prepare(sql), batch };
  return getDataAccess({ DB: raced } as unknown as Env);
};
const refundDateIs = (id: string, at: number) =>
  db.prepare("UPDATE registration SET no_refund_after = ? WHERE id = ?").bind(at, id).run();
const entries = async (id: string) =>
  (
    await db
      .prepare(
        "SELECT kind, amount_cents AS cents FROM registration_entry WHERE registration_id = ?",
      )
      .bind(id)
      .all<{ kind: string; cents: number }>()
  ).results.map((e: { kind: string; cents: number }) => `${e.kind} ${e.cents}`);

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  events = getPaymentEvents({ DB: db } as unknown as Env);
  await db.batch([
    insertUser(db, "u-chair"),
    insertUser(db, "u-prof"),
    db.prepare(
      `INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('${ED}', '${ED}', 'Meeting', 'spring', 2027, 'registration_open', 1, 1)`,
    ),
  ]);
  const add = async (
    name: keyof typeof fees,
    kind: "attendance" | "addon",
    amountCents: number,
    capacity?: number,
  ) => {
    const fee = { kind, label: name, amountCents, capacity };
    fees[name] = (await da.registrationCategories.create(admin, ED, fee)).id;
  };
  await add("student", "attendance", 5000);
  await add("postdoc", "attendance", 9000);
  await add("small", "attendance", 1000, 1);
  await add("dinner", "addon", 2000, 3);
});
beforeEach(async () => {
  await db.prepare("UPDATE registration SET status = 'canceled'").run();
});
after(() => mf.dispose());

// Two people paid together; the first cancels and gets their share back.
const refundedOutOfGroup = async () => {
  const a = await register(fees.student);
  const b = await register(fees.student);
  const paid = await payOnline();
  await da.registrations.setStatus(chair, a.id, "canceled");
  await events.refunded("paypal", paid.captureId, 5000);
  await da.registrations.recordRefund(chair, a.id, 5000);
  return { a: a.id, b: b.id, ...paid };
};

test("a person refunded out of a group payment and restored owes the price, and can pay it any way", async () => {
  const { a, b, captureId } = await refundedOutOfGroup();
  await da.registrations.setStatus(chair, a, "active");
  assert.equal((await listed(a)).balanceCents, 5000);
  assert.equal((await listed(a)).paymentReceived, null);
  await da.registrationAdjust.adjustTotal(chair, a, { totalCents: 4000, note: "Agreed" });
  await da.registrations.markPaid(chair, a, { method: "check", ref: "CHECK-9" });
  assert.equal((await row(a))?.payment_ref, "CHECK-9");
  assert.equal((await listed(a)).balanceCents, 0);
  // The check is by hand, so it is undone by hand, and online payment is open again.
  await da.registrations.setPayment(chair, a, "unpaid");
  assert.equal((await listed(a)).balanceCents, 4000);
  // Canceled while unpaid: no money is behind it.
  await da.registrations.setStatus(chair, a, "canceled");
  assert.equal((await listed(a)).refundDue, false);
  await da.registrations.setStatus(chair, a, "active");
  await payOnline();
  assert.equal((await listed(a)).paidCents, 4000);
  // The rest of the group's payment is refunded: only the person it still paid for is.
  assert.equal(await events.refunded("paypal", captureId, 10000), "refunded");
  assert.equal((await listed(a)).paidCents, 4000);
  assert.equal((await row(b))?.payment_status, "refunded");
});

test("someone refunded out of a group payment may register again, and the earlier payment stays on record", async () => {
  const { a, paymentId } = await refundedOutOfGroup();
  const { email } = await listed(a);
  await db.prepare("UPDATE registration SET account_deleted_at = 1, badge_printed_at = 1").run();
  assert.equal((await register(fees.postdoc, email)).id, a);
  const stored = await row(a);
  assert.equal(stored?.balance_cents, 9000);
  assert.equal(stored?.payment_status, "unpaid");
  assert.equal(stored?.account_deleted_at, null);
  assert.equal(stored?.badge_printed_at, null);
  assert.deepEqual((await entries(a)).sort(), [
    "adjustment 0",
    "adjustment 4000",
    "charge 5000",
    "payment -5000",
    "payment 5000",
    "refund -5000",
    "refund 5000",
  ]);
  assert.equal((await paymentOf(paymentId)).flags.unassignedRefundCents, 0);
  const again = await payOnline();
  assert.ok(again.paymentId);
  assert.equal((await listed(a)).paidCents, 9000);
});

test("a second registration after a refund and a cancel keeps the payment on record too", async () => {
  const { a, paymentId } = await refundedOutOfGroup();
  const { email } = await listed(a);
  await register(fees.student, email);
  await da.registrations.setStatus(chair, a, "canceled");
  assert.equal((await register(fees.student, email)).id, a);
  assert.ok((await entries(a)).includes("payment -5000"));
  assert.equal((await listed(a)).balanceCents, 5000);
  assert.equal((await paymentOf(paymentId)).flags.unassignedRefundCents, 0);
  await da.registrations.markPaid(chair, a, { method: "check", ref: "CHECK-10" });
  assert.equal((await row(a))?.payment_ref, "CHECK-10");
  await da.registrations.setPayment(chair, a, "unpaid");
  await payOnline();
  assert.equal((await listed(a)).paidCents, 5000);
});

test("canceling after the refund date keeps the fee and still owes back what was paid past the price", async () => {
  const { id } = await register(fees.postdoc);
  await da.registrations.markPaid(chair, id, { method: "check", ref: "1" });
  await da.registrationChanges.change(prof, id, { categoryId: fees.student });
  assert.equal((await listed(id)).refundOwedCents, 4000);
  await refundDateIs(id, Date.now() - DAY);
  await da.registrations.setStatus(chair, id, "canceled");
  const shown = await listed(id);
  assert.equal(shown.refundOwedCents, 4000);
  assert.equal(shown.refundDue, true);
  const home = await da.attention.home(chair);
  const due = (await da.registrations.listForEdition(chair, ED)).filter((r) => r.refundDue);
  assert.equal(home.meetings[0]?.refundsDue, due.length);
  assert.equal((await da.registrationOwn.receipt(prof, id)).registration.refundOwedCents, 4000);
  await da.registrations.recordRefund(chair, id, 4000);
  assert.equal((await listed(id)).refundOwedCents, 0);
  assert.equal((await listed(id)).feeKept, true);
});

test("a payment that lands after a late cancel is owed back in full", async () => {
  const { id } = await register(fees.student);
  await refundDateIs(id, Date.now() - DAY);
  const orderId = `S-${++serial}`;
  await da.payments.start(prof, ED, stubCheckout(orderId));
  await da.registrations.setStatus(chair, id, "canceled");
  const capture = { captureId: `CAP-${orderId}`, amountCents: 5000, currency: "usd" };
  await events.completed("paypal", orderId, capture);
  assert.equal((await listed(id)).refundOwedCents, 5000);
});

test("marked not paid, a registration owes its price and no more, whatever was kept or forgiven", async () => {
  const kept = await register(fees.postdoc);
  await refundDateIs(kept.id, Date.now() - DAY);
  await da.registrations.markPaid(chair, kept.id, { method: "check", ref: "2" });
  await da.registrationChanges.change(prof, kept.id, { categoryId: fees.student });
  assert.equal((await listed(kept.id)).keptCents, 4000);
  await da.registrations.setPayment(chair, kept.id, "unpaid");
  assert.equal((await listed(kept.id)).balanceCents, 5000);

  const forgiven = await register(fees.student);
  await da.registrations.markPaid(chair, forgiven.id, { method: "check", ref: "3" });
  await da.registrations.recordRefund(chair, forgiven.id, 1000);
  await da.registrations.setStatus(chair, forgiven.id, "canceled");
  await da.registrations.recordRefund(chair, forgiven.id, 4000);
  await da.registrations.setStatus(chair, forgiven.id, "active");
  assert.equal((await listed(forgiven.id)).balanceCents, 5000);
  assert.equal((await listed(forgiven.id)).refundWaivedCents, 0);

  const free = await register(fees.student);
  await da.registrations.setPayment(chair, free.id, "waived");
  await da.registrations.setPayment(chair, free.id, "unpaid");
  assert.equal((await listed(free.id)).balanceCents, 5000);
});

test("a refund recorded before PayPal reports it is that report's, and is not returned twice", async () => {
  const { id } = await register(fees.student);
  const first = await payOnline();
  await da.registrationChanges.change(prof, id, { categoryId: fees.postdoc });
  await payOnline();
  await assert.rejects(da.registrations.recordRefund(chair, id, 1000), /Choose the payment/);
  await assert.rejects(
    da.registrations.recordRefund(chair, id, 5001, first.paymentId),
    /one refund for each payment/,
  );
  await da.registrations.recordRefund(chair, id, 1000, first.paymentId);
  await events.refunded("paypal", first.captureId, 1000);
  assert.equal((await paymentOf(first.paymentId)).flags.unassignedRefundCents, 0);
  assert.equal((await listed(id)).paidCents, 8000);
  await events.refunded("paypal", first.captureId, 5000);
  // $90 taken, $10 and then the other $40 of the first payment returned.
  assert.equal((await listed(id)).paidCents, 4000);
  assert.equal((await listed(id)).balanceCents, 4000);
});

test("answers saved while the registration changes are refused, not written over the change", async () => {
  const { id } = await register(fees.student);
  const raced = beforeWrite(() => da.registrations.setStatus(chair, id, "canceled"));
  await assert.rejects(
    raced.registrationOwn.updateAnswers(prof, id, { dietary: "vegan", photoOk: false }),
    /changed while you were saving/,
  );
  assert.equal((await row(id))?.dietary, null);
});

test("nothing is recorded as paid when nothing is owed", async () => {
  const { id } = await register(fees.student);
  await da.registrations.markPaid(chair, id, { method: "check", ref: "4" });
  const again = da.registrations.markPaid(chair, id, { method: "check", ref: "5" });
  await assert.rejects(again, /Nothing is owed/);
  assert.equal((await row(id))?.payment_ref, "4");
});

test("a recorded refund answers the payment whose refund waits, and a whole refund returns only what is left of it", async () => {
  const { id } = await register(fees.student);
  const first = await payOnline();
  await da.registrationChanges.change(prof, id, { categoryId: fees.postdoc });
  const second = await payOnline();
  await events.refunded("paypal", first.captureId, 1000);
  await events.refunded("paypal", second.captureId, 1500);
  const waiting = (await da.registrations.heldPayments(chair, id)).map((p) => p.reportedCents);
  assert.deepEqual(waiting, [1000, 1500]);
  await da.registrations.recordRefund(chair, id, 1500, second.paymentId);
  await da.registrations.recordRefund(chair, id, 1000, first.paymentId);
  for (const { paymentId } of [first, second])
    assert.equal((await paymentOf(paymentId)).flags.unassignedRefundCents, 0);
  await events.refunded("paypal", first.captureId, 5000);
  // $90 taken, $15 and $50 returned.
  assert.equal((await listed(id)).paidCents, 2500);
});

test("a refund recorded before PayPal reports it is not left unassigned when the report comes", async () => {
  const { id } = await register(fees.student);
  const { captureId, paymentId } = await payOnline();
  await da.registrations.recordRefund(chair, id, 2000);
  await events.refunded("paypal", captureId, 2000);
  assert.equal((await paymentOf(paymentId)).flags.unassignedRefundCents, 0);
});

// Two online payments, both returned, taken back out by a restore or by Mark Not Paid.
const reversedByHand = async (how: "restored" | "marked not paid") => {
  const { id } = await register(fees.student);
  const first = await payOnline();
  await da.registrationChanges.change(prof, id, { categoryId: fees.postdoc });
  const second = await payOnline();
  if (how === "restored") await da.registrations.setStatus(chair, id, "canceled");
  await da.registrations.recordRefund(chair, id, 5000, first.paymentId);
  await da.registrations.recordRefund(chair, id, 4000, second.paymentId);
  if (how === "restored") await da.registrations.setStatus(chair, id, "active");
  else await da.registrations.setPayment(chair, id, "unpaid");
  assert.equal((await listed(id)).balanceCents, 9000);
  return id;
};

test("a recorded refund that was reversed is not taken for the whole refund of a later payment", async () => {
  for (const how of ["restored", "marked not paid"] as const) {
    const id = await reversedByHand(how);
    const third = await payOnline();
    assert.equal(await events.refunded("paypal", third.captureId, 9000), "refunded");
    assert.equal((await row(id))?.payment_status, "refunded");
    assert.equal((await listed(id)).paidCents, 0);
  }
});

test("a recorded refund that was reversed is not taken for a part refund of a later payment", async () => {
  // Dearer by $30, so a part refund can be as large as the reversed entry.
  for (const sameTime of [false, true]) {
    const id = await reversedByHand("restored");
    await da.registrationAdjust.adjustTotal(chair, id, { totalCents: 12000, note: "Agreed" });
    const third = await payOnline();
    if (sameTime)
      await db
        .prepare("UPDATE registration_entry SET created_at = 1 WHERE registration_id = ?")
        .bind(id)
        .run();
    await events.refunded("paypal", third.captureId, 9000);
    assert.equal((await paymentOf(third.paymentId)).flags.unassignedRefundCents, 9000);
    await da.registrations.recordRefund(chair, id, 9000);
    assert.equal((await paymentOf(third.paymentId)).flags.unassignedRefundCents, 0);
    assert.equal((await listed(id)).paidCents, 3000);
    assert.equal(await events.refunded("paypal", third.captureId, 12000), "refunded");
    assert.equal((await row(id))?.payment_status, "refunded");
  }
});

test("a refund recorded after a reversal is the later payment's, and one before it still the earlier payment's", async () => {
  const { id } = await register(fees.student);
  const first = await payOnline();
  await da.registrationChanges.change(prof, id, { categoryId: fees.postdoc });
  const second = await payOnline();
  await da.registrations.setStatus(chair, id, "canceled");
  await da.registrations.recordRefund(chair, id, 3000, first.paymentId);
  await da.registrations.recordRefund(chair, id, 4000, second.paymentId);
  await da.registrations.recordRefund(chair, id, 2000, first.paymentId);
  await da.registrations.setStatus(chair, id, "active");
  const third = await payOnline();
  await da.registrationAdjust.adjustTotal(chair, id, { totalCents: 10000, note: "Agreed" });
  await payOnline();
  await da.registrations.recordRefund(chair, id, 2000, third.paymentId);
  await events.refunded("paypal", third.captureId, 3000);
  assert.equal((await paymentOf(third.paymentId)).flags.unassignedRefundCents, 1000);
  await events.refunded("paypal", first.captureId, 3000);
  assert.equal((await paymentOf(first.paymentId)).flags.unassignedRefundCents, 0);
  assert.equal((await listed(id)).paidCents, 8000);
});

test("money returned of a payment for another amount is on the payment, in part and in whole", async () => {
  await register(fees.student);
  const orderId = `S-${++serial}`;
  const { id } = await da.payments.start(prof, ED, stubCheckout(orderId));
  const captureId = `CAP-${orderId}`;
  await events.completed("paypal", orderId, { captureId, amountCents: 6000, currency: "usd" });
  assert.equal(await events.refunded("paypal", captureId, 1000), "partial");
  assert.equal((await paymentOf(id)).refundedCents, 1000);
  assert.equal(await events.refunded("paypal", captureId, 6000), "refunded");
  assert.equal((await paymentOf(id)).refundedCents, 6000);
});

test("a change leaves an attempt PayPal may have charged for PayPal to answer", async () => {
  const { id } = await register(fees.student);
  const orderId = `S-${++serial}`;
  const started = await da.payments.start(prof, ED, stubCheckout(orderId));
  // The attempt turns pending between the check and the write.
  await db.exec(
    "CREATE TRIGGER turns_pending BEFORE UPDATE OF total_cents ON registration BEGIN UPDATE payment SET status = 'pending' WHERE status = 'created'; END",
  );
  await da.registrationChanges.change(prof, id, { categoryId: fees.postdoc });
  await db.exec("DROP TRIGGER turns_pending");
  assert.equal((await paymentOf(started.id)).status, "pending");
  assert.equal((await paymentOf(started.id)).taken, false);
  await db.prepare("UPDATE payment SET status = 'failed' WHERE id = ?").bind(started.id).run();
});

test("a restore takes no more places than are left, counting an add-on bought at two prices as one", async () => {
  const dinner = (quantity: number) => ({ [fees.dinner]: quantity });
  const { id } = await register(fees.student, undefined, dinner(1));
  await db
    .prepare(
      "INSERT INTO registration_item (id, registration_id, category_id, label, quantity, amount_cents) VALUES ('i-2', ?, ?, 'dinner', 1, 1500)",
    )
    .bind(id, fees.dinner)
    .run();
  await da.registrations.setStatus(chair, id, "canceled");
  await register(fees.student, undefined, dinner(2));
  await assert.rejects(da.registrations.setStatus(chair, id, "active"), /dinner is full/);

  // The last place goes to someone else between the check and the write.
  const seat = await register(fees.small);
  await da.registrations.setStatus(chair, seat.id, "canceled");
  const restore = beforeWrite(() => register(fees.small)).registrations.setStatus(
    chair,
    seat.id,
    "active",
  );
  await assert.rejects(restore);
  assert.equal(await da.registrations.taken({ id: fees.small, kind: "attendance" }), 1);
});

test("someone who loses the last place while changing is told it is full", async () => {
  const [mine, other] = [await register(fees.student), await register(fees.student)];
  const change = beforeWrite(() =>
    da.registrationChanges.change(chair, other.id, { categoryId: fees.small }),
  ).registrationChanges.change(prof, mine.id, { categoryId: fees.small });
  await assert.rejects(change, /small is full/);
  assert.equal((await row(mine.id))?.total_cents, 5000);
});

test("the reason for a change reaches organizers only, and a hand-over's names only them and who made it", async () => {
  const { id } = await register(fees.student, "u-prof@example.com");
  await da.registrationAdjust.adjustTotal(chair, id, { totalCents: 4000, note: "Private" });
  await db.batch([insertUser(db, "u-new", "new@example.com")]);
  await da.registrationChanges.handOver(prof, id, {
    firstName: "New",
    lastName: "Holder",
    email: "new@example.com",
  });
  const holder = JSON.stringify(
    await da.registrationChanges.history({ userId: "u-new", grants: [] } as Actor, id),
  );
  assert.doesNotMatch(holder, /Private|Pat Lee|u-chair|u-prof/);
  const organizer = JSON.stringify(await da.registrationChanges.history(chair, id));
  assert.match(organizer, /Private/);
  assert.match(organizer, /Pat Lee/);
});

test("a registrant's list holds only what its page shows", async () => {
  await register(fees.student);
  const [mine] = await da.registrations.listMine(prof, ED);
  for (const key of ["adminNote", "personId", "revision", "accountDeletedAt", "checkInCode"])
    assert.equal(key in mine!, false, key);
});

test("checking in again keeps the arrival time, and the count says what became of each", async () => {
  const [here, waiting, gone] = [
    await register(fees.student),
    await register(fees.student),
    await register(fees.student),
  ];
  await da.registrations.setStatus(chair, gone.id, "canceled");
  await db.prepare("UPDATE registration SET checked_in_at = 5 WHERE id = ?").bind(here.id).run();
  const ids = [here.id, waiting.id, gone.id];
  const { checkInMany } = await import("../app/lib/registration-actions.server");
  assert.deepEqual(await checkInMany(da, chair, ED, ids), {
    ok: "1 checked in; 1 already in; 1 canceled.",
  });
  assert.equal((await row(here.id))?.checked_in_at, 5);
});

test("what to plan for counts the registration types beside the add-ons", async () => {
  await register(fees.student, undefined, { [fees.dinner]: 1 });
  await register(fees.student);
  const needs = registrationNeeds(await da.registrations.listForEdition(chair, ED), false);
  assert.deepEqual(needs.ordered, [
    { label: "student", quantity: 2 },
    { label: "dinner", quantity: 1 },
  ]);
});

test("a line of history says what changed, by how much, and why", () => {
  const line = {
    kind: "adjustment",
    amountCents: -1000,
    fromText: "Student",
    toText: "Student",
    fromTotalCents: 5000,
    toTotalCents: 4000,
    note: "Agreed",
    actorRole: "organizer" as const,
  };
  const money = (cents: number) => `$${cents / 100}`;
  assert.equal(
    changeLine(line, money),
    "Total changed from $50 to $40 by an organizer. Reason: Agreed.",
  );
  assert.equal(
    changeLine({ ...line, toText: "Postdoc", note: null }, money),
    "Changed from Student to Postdoc ($50 to $40) by an organizer.",
  );
});

test("money kept from a canceled registration counts as received, and not as billed", async () => {
  const { id } = await register(fees.student);
  await da.registrations.markPaid(chair, id, { method: "check", ref: "6" });
  await refundDateIs(id, Date.now() - DAY);
  await da.registrations.setStatus(chair, id, "canceled");
  const own = (await da.registrations.listForEdition(chair, ED)).filter((r) => r.id === id);
  const { received, billed, refundsDue } = summarizeRegistrations(own);
  assert.deepEqual({ received, billed, refundsDue }, { received: 5000, billed: 0, refundsDue: 0 });
});

test("a meeting's missing check-in codes are made together, however many there are", async () => {
  for (let i = 0; i < 5; i += 1) await register(fees.student);
  await db.prepare("UPDATE registration SET check_in_code = NULL").run();
  let asked = 0;
  const counted = {
    prepare: (sql: string) => {
      asked += 1;
      return db.prepare(sql);
    },
    batch: (statements: D1PreparedStatement[]) => db.batch(statements as never),
  };
  const ids = (await da.badges.list(chair, ED)).map((r) => r.id);
  const codes = await getDataAccess({ DB: counted } as unknown as Env).badges.codes(chair, ED, ids);
  assert.equal(new Set(codes.values()).size, 5);
  assert.ok(asked <= 4, `${asked} queries`);
});
