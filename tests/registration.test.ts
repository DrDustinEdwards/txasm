import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { priceSelection } from "../app/lib/data-access/registration-pricing";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  AlreadyExistsError,
  DeadlinePassedError,
  FieldErrors,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import { registrationWindow } from "../app/lib/data-access/registrations";
import { priceNow } from "../app/lib/data-access/registration-pricing";
import { parseFee, parseRegistration } from "../app/lib/registration-form.server";
import { getDataAccess } from "../app/lib/data-access";
import { registrationInfo } from "../app/lib/registration-info.server";
import { openTestData, stubCheckout } from "./d1";

// Registration (migrations 0049 and 0050): a meeting defines its own fees, a signed-in person registers themselves or
// others, the price is worked out on the server, and organizers record payments.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const mentor: Actor = { userId: "u-mentor", grants: [] } as Actor;
const other: Actor = { userId: "u-other", grants: [] } as Actor;
const DAY = 86_400_000;
// A day ahead of the real clock: some rules read the real time, so a fixed date would pass only until it came.
const NOW = new Date().setUTCHours(0, 0, 0, 0) + DAY;
let student = "";
let faculty = "";
let room = "";

const attendee = (email: string, categoryId: string, extra = {}) => ({
  categoryId,
  firstName: "Zed",
  lastName: "Quillfeather",
  email,
  photoOk: true,
  ...extra,
});

before(async () => {
  ({ mf, da } = await openTestData());
  const db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 1, 1), ('u-mentor', 'mentor@example.com', 1, 1), ('u-other', 'other@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-open', 'spring-2027', 'Sample meeting', 'spring', 2027, 'registration_open', 1, 1), ('ed-draft', 'fall-2027', 'Later meeting', 'fall', 2027, 'draft', 1, 1), ('ed-done', 'fall-2026', 'Past meeting', 'fall', 2026, 'archived', 1, 1)",
    ),
  ]);
  const fees = da.registrationCategories;
  student = (
    await fees.create(admin, "ed-open", {
      kind: "attendance",
      label: "Presenting student",
      amountCents: 6000,
      earlyAmountCents: 4500,
      earlyUntil: new Date(NOW + DAY),
    })
  ).id;
  faculty = (
    await fees.create(admin, "ed-open", {
      kind: "attendance",
      label: "Faculty",
      amountCents: 13000,
      capacity: 1,
    })
  ).id;
  room = (
    await fees.create(admin, "ed-open", { kind: "addon", label: "Hotel room", amountCents: 9900 })
  ).id;
});

after(() => mf.dispose());

test("registration is open from its stage until the meeting is complete, inside its dates", () => {
  const ed = { status: "registration_open", registrationOpensAt: null, registrationClosesAt: null };
  assert.equal(registrationWindow({ ...ed, status: "draft" } as never), "notYet");
  assert.equal(registrationWindow(ed as never), "open");
  assert.equal(registrationWindow({ ...ed, status: "scheduled" } as never), "open");
  assert.equal(registrationWindow({ ...ed, status: "archived" } as never), "closed");
  assert.equal(
    registrationWindow({ ...ed, registrationClosesAt: new Date(NOW - DAY) } as never, NOW),
    "closed",
  );
});

test("the early price holds until its date", () => {
  const fee = { amountCents: 6000, earlyAmountCents: 4500, earlyUntil: new Date(NOW) };
  assert.equal(priceNow(fee, NOW - 1), 4500);
  // The date is typed to the minute, so the early price holds through that whole minute.
  assert.equal(priceNow(fee, NOW + 59_999), 4500);
  assert.equal(priceNow(fee, NOW + 60_000), 6000);
  assert.equal(priceNow({ amountCents: 6000, earlyAmountCents: null, earlyUntil: null }), 6000);
});

test("only an admin sets fees, and an early price needs its date", async () => {
  const fee = { kind: "attendance" as const, label: "Guest", amountCents: 6000 };
  await assert.rejects(da.registrationCategories.create(mentor, "ed-open", fee), ForbiddenError);
  await assert.rejects(
    da.registrationCategories.create(admin, "ed-open", { ...fee, earlyAmountCents: 100 }),
    ValidationError,
  );
});

test("a person registers others; the server sets the price and add-ons are added", async () => {
  const early = await da.registrations.register(
    mentor,
    "ed-open",
    attendee("Student@Example.com", student, { addons: { [room]: 2 } }),
    NOW,
  );
  assert.equal(early.totalCents, 4500 + 2 * 9900);
  const late = await da.registrations.register(
    mentor,
    "ed-open",
    attendee("second@example.com", student),
    NOW + 2 * DAY,
  );
  assert.equal(late.totalCents, 6000);

  const mine = await da.registrations.listMine(mentor, "ed-open");
  assert.deepEqual(mine.map((row) => row.email).sort(), [
    "second@example.com",
    "student@example.com",
  ]);
  assert.equal((await da.registrations.listMine(other)).length, 0);
});

test("the same address cannot register twice, a full type refuses, and the form must be complete", async () => {
  const reg = da.registrations;
  await assert.rejects(
    reg.register(other, "ed-open", attendee("STUDENT@example.com", student), NOW),
    AlreadyExistsError,
  );
  await reg.register(other, "ed-open", attendee("prof@example.com", faculty), NOW);
  await assert.rejects(
    reg.register(other, "ed-open", attendee("prof2@example.com", faculty), NOW),
    /full/,
  );
  await assert.rejects(
    reg.register(other, "ed-open", attendee("x@example.com", room), NOW),
    ValidationError,
  );
  await assert.rejects(
    reg.register(other, "ed-draft", attendee("x@example.com", student), NOW),
    ValidationError,
  );
  await assert.rejects(
    reg.register(other, "ed-done", attendee("x@example.com", student), NOW),
    DeadlinePassedError,
  );
});

test("a refused registration names every field in error at once", async () => {
  const bad = attendee(" ", "no-such-type", { firstName: "", lastName: "" });
  await assert.rejects(
    da.registrations.register(other, "ed-open", bad, NOW),
    (error: unknown) =>
      error instanceof FieldErrors &&
      error.fields.map((f) => f.id).join() === "categoryId,firstName,lastName,email",
  );
});

test("organizers see the list and record payments; a canceled place opens up again", async () => {
  const reg = da.registrations;
  await assert.rejects(reg.listForEdition(mentor, "ed-open"), ForbiddenError);
  const rows = await reg.listForEdition(admin, "ed-open");
  const first = rows.find((row) => row.email === "student@example.com");
  assert.ok(first);
  assert.deepEqual(
    first.items.map((item) => [item.label, item.quantity, item.amountCents]),
    [["Hotel room", 2, 9900]],
  );

  await assert.rejects(reg.markPaid(mentor, first.id, { method: "check" }), ForbiddenError);
  await reg.markPaid(admin, first.id, { method: "check", ref: "1042" });
  await assert.rejects(reg.cancelMine(mentor, first.id), /paid/);
  await assert.rejects(reg.cancelMine(other, first.id), NotFoundError);

  const prof = rows.find((row) => row.email === "prof@example.com");
  assert.ok(prof);
  await reg.cancelMine(other, prof.id);
  // A second press writes no second line.
  const entries = await mf.getD1Database("DB");
  const lines = () =>
    entries
      .prepare("SELECT count(*) AS n FROM registration_entry WHERE registration_id = ?")
      .bind(prof.id)
      .first<{ n: number }>();
  const before = (await lines())?.n;
  await reg.cancelMine(other, prof.id);
  assert.equal((await lines())?.n, before);
  // Someone else cannot take the canceled row over; the person who made it can register again.
  await assert.rejects(
    reg.register(mentor, "ed-open", attendee("prof@example.com", faculty), NOW),
    AlreadyExistsError,
  );
  const again = await reg.register(other, "ed-open", attendee("prof@example.com", faculty), NOW);
  assert.equal(again.id, prof.id);

  const after = await reg.listForEdition(admin, "ed-open");
  const paid = after.find((row) => row.id === first.id);
  assert.equal(paid?.paymentStatus, "paid");
  assert.equal(paid?.paymentRef, "1042");
  assert.equal(after.find((row) => row.id === prof.id)?.registeredById, "u-other");
});

test("a new meeting copies the last one's fees without its early dates", async () => {
  const { copied } = await da.registrationCategories.copyFrom(admin, "ed-draft", "ed-open");
  assert.equal(copied, 3);
  const fees = await da.registrationCategories.listForEdition(admin, "ed-draft");
  assert.deepEqual(fees.map((fee) => fee.label).sort(), [
    "Faculty",
    "Hotel room",
    "Presenting student",
  ]);
  assert.ok(fees.every((fee) => fee.earlyUntil === null && fee.earlyAmountCents === null));
});

test("two people registering for the last place at the same moment never oversell it", async () => {
  const fee = await da.registrationCategories.create(admin, "ed-open", {
    kind: "attendance",
    label: "Last place",
    amountCents: 1000,
    capacity: 1,
  });
  const tries = await Promise.allSettled(
    ["race1@example.com", "race2@example.com", "race3@example.com"].map((email) =>
      da.registrations.register(other, "ed-open", attendee(email, fee.id), NOW),
    ),
  );
  // Exactly one: the place is sold once, never twice and never to nobody.
  assert.equal(tries.filter((t) => t.status === "fulfilled").length, 1);
  assert.equal(await da.registrations.taken(fee), 1);
  for (const t of tries) {
    if (t.status === "rejected") assert.match(String(t.reason), /Last place is full/);
  }
});

test("a registration that lands between the check and the write takes the last place, and the late one leaves nothing", async () => {
  const fee = await da.registrationCategories.create(admin, "ed-open", {
    kind: "attendance",
    label: "Final seat",
    amountCents: 1000,
    capacity: 1,
  });
  const ticket = await da.registrationCategories.create(admin, "ed-open", {
    kind: "addon",
    label: "Dinner ticket",
    amountCents: 500,
    capacity: 3,
  });
  const db = await mf.getD1Database("DB");
  // The other registrant's rows go in the moment before this registration's batch runs: after its check passed.
  const racing = (competitor: string[]) => {
    let done = false;
    return getDataAccess({
      DB: new Proxy(db, {
        get(target, key) {
          const value = Reflect.get(target, key) as unknown;
          if (key === "batch") {
            return async (statements: unknown[]) => {
              if (!done) {
                done = true;
                await db.batch(competitor.map((sql) => db.prepare(sql)));
              }
              return (value as (s: unknown[]) => Promise<unknown>).call(target, statements);
            };
          }
          return typeof value === "function" ? (value as () => unknown).bind(target) : value;
        },
      }),
    } as unknown as Env);
  };
  const seat = `INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, status, total_cents, created_at, updated_at) VALUES ('r-first', 'ed-open', 'u-other', '${fee.id}', 'Final seat', 'Ann', 'First', 'first-seat@example.com', 'active', 1000, 1, 1)`;
  await assert.rejects(
    racing([seat]).registrations.register(
      mentor,
      "ed-open",
      attendee("late-seat@example.com", fee.id),
      NOW,
    ),
    (error) => error instanceof ValidationError && /Final seat is full/.test(error.message),
  );
  assert.equal(await da.registrations.taken(fee), 1);
  const left = await db
    .prepare("SELECT count(*) AS n FROM registration WHERE email = 'late-seat@example.com'")
    .first<{ n: number }>();
  assert.equal(left?.n, 0);

  // An add-on: two of three tickets go to the other registrant first, so two more would be four.
  const tickets = [
    `INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, status, total_cents, created_at, updated_at) VALUES ('r-dinner', 'ed-open', 'u-other', '${student}', 'Presenting student', 'Bo', 'Dinner', 'dinner-first@example.com', 'active', 1000, 1, 1)`,
    `INSERT INTO registration_item (id, registration_id, category_id, label, quantity, amount_cents) VALUES ('ri-dinner', 'r-dinner', '${ticket.id}', 'Dinner ticket', 2, 500)`,
  ];
  await assert.rejects(
    racing(tickets).registrations.register(
      mentor,
      "ed-open",
      attendee("late-dinner@example.com", student, { addons: { [ticket.id]: 2 } }),
      NOW,
    ),
    (error) =>
      error instanceof ValidationError && /Dinner ticket has 1 place left/.test(error.message),
  );
  assert.equal(await da.registrations.taken(ticket), 2);
  // One more still fits.
  await da.registrations.register(
    mentor,
    "ed-open",
    attendee("one-dinner@example.com", student, { addons: { [ticket.id]: 1 } }),
    NOW,
  );
  assert.equal(await da.registrations.taken(ticket), 3);
});

test("a canceled registration is taken over only by its own registrant or a chair, and never once paid", async () => {
  const first = await da.registrations.register(
    mentor,
    "ed-open",
    attendee("takeover@example.com", student),
    NOW,
  );
  await da.payments.start(mentor, "ed-open", stubCheckout("O-take"));
  await da.registrations.setStatus(admin, first.id, "canceled");
  const db = await mf.getD1Database("DB");
  const attempt = (status: string) =>
    db
      .prepare("UPDATE payment SET status = ? WHERE provider_order_id = 'O-take'")
      .bind(status)
      .run();
  // A payment tried for it whose answer is not known holds the retake back; a checkout only opened is closed by it.
  await attempt("pending");
  await assert.rejects(
    da.registrations.register(mentor, "ed-open", attendee("takeover@example.com", student), NOW),
    /still being confirmed/,
  );
  await attempt("created");

  // Someone else cannot take the address over, and is not told whose it was.
  await assert.rejects(
    da.registrations.register(other, "ed-open", attendee("takeover@example.com", student), NOW),
    (error) => error instanceof AlreadyExistsError && !/takeover@example\.com/.test(error.message),
  );
  const row = await db
    .prepare("SELECT registered_by_id FROM registration WHERE id = ?")
    .bind(first.id)
    .first<{ registered_by_id: string }>();
  assert.equal(row?.registered_by_id, "u-mentor");

  // The registrant can register again, and the row keeps its id.
  const again = await da.registrations.register(
    mentor,
    "ed-open",
    attendee("takeover@example.com", student),
    NOW,
  );
  assert.equal(again.id, first.id);
  const closed = await db
    .prepare("SELECT status FROM payment WHERE provider_order_id = 'O-take'")
    .first<{ status: string }>();
  assert.equal(closed?.status, "failed");

  // Active rows give the same plain answer, without the address.
  await assert.rejects(
    da.registrations.register(other, "ed-open", attendee("takeover@example.com", student), NOW),
    (error) => error instanceof AlreadyExistsError && !/takeover@example\.com/.test(error.message),
  );

  // A paid row that was canceled keeps its payment record and is refused, even for its registrant or a chair.
  await da.registrations.markPaid(admin, again.id, { method: "check", ref: "chk-1" });
  await da.registrations.setStatus(admin, again.id, "canceled");
  for (const actor of [mentor, admin]) {
    await assert.rejects(
      da.registrations.register(actor, "ed-open", attendee("takeover@example.com", student), NOW),
      AlreadyExistsError,
    );
  }
  const kept = await db
    .prepare("SELECT payment_status, payment_ref, paid_at FROM registration WHERE id = ?")
    .bind(first.id)
    .first<{ payment_status: string; payment_ref: string; paid_at: number }>();
  assert.equal(kept?.payment_status, "paid");
  assert.equal(kept?.payment_ref, "chk-1");
  assert.ok(kept?.paid_at);
});

test("a fee's price and limit, and an add-on's quantity, refuse negative, fractional and huge numbers", async () => {
  const fee = { kind: "attendance" as const, label: "Odd", amountCents: 100 };
  const create = (extra: object) =>
    da.registrationCategories.create(admin, "ed-open", { ...fee, ...extra });
  for (const amountCents of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    await assert.rejects(create({ amountCents }), ValidationError, String(amountCents));
  }
  for (const capacity of [0, -3, 2.5, Number.NaN]) {
    await assert.rejects(create({ capacity }), ValidationError, String(capacity));
  }
  await assert.rejects(
    create({ earlyAmountCents: -5, earlyUntil: new Date(NOW) }),
    ValidationError,
  );

  // An upper bound too: a price over $10,000 or a limit over 100,000 is refused with a message that names it.
  await assert.rejects(create({ amountCents: 1_000_001 }), /\$10,000 or less/);
  await assert.rejects(
    create({ earlyAmountCents: 2_000_000, earlyUntil: new Date(NOW) }),
    /early price must be \$10,000/,
  );
  await assert.rejects(create({ capacity: 100_001 }), /100,000 or fewer/);
  await assert.rejects(create({ capacity: Number.MAX_SAFE_INTEGER }), ValidationError);
  const edge = await create({ amountCents: 1_000_000, capacity: 100_000, label: "Edge" });
  assert.equal(edge.amountCents, 1_000_000);
  assert.equal(edge.capacity, 100_000);

  // The forms: a price in dollars is bounded and a limit must be a whole number.
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    data.set("kind", "attendance");
    data.set("label", "Odd");
    for (const [name, value] of Object.entries(fields)) data.set(name, value);
    return data;
  };
  assert.throws(() => parseFee(form({ fee: "-5" })), ValidationError);
  assert.throws(() => parseFee(form({ fee: "1e12" })), ValidationError);
  assert.throws(() => parseFee(form({ fee: "99999999999999" })), ValidationError);
  assert.equal(parseFee(form({ fee: "12.50" })).amountCents, 1250);
  const limited = parseFee(form({ fee: "5", capacity: "2.5" }));
  await assert.rejects(create(limited), ValidationError);

  const addonsOf = (quantity: string) => {
    const data = form({ firstName: "A" });
    data.set(`addon:${room}`, quantity);
    return parseRegistration(data).addons;
  };
  for (const quantity of ["2.5", "21", "1e9", "Infinity"]) {
    await assert.rejects(
      da.registrations.register(
        other,
        "ed-open",
        attendee(`q${quantity.replace(/\W/g, "")}@example.com`, student, {
          addons: addonsOf(quantity),
        }),
        NOW,
      ),
      ValidationError,
      quantity,
    );
  }
  // A negative or unreadable quantity is no add-on at all, not a discount.
  const none = await da.registrations.register(
    other,
    "ed-open",
    attendee("nodiscount@example.com", student, {
      addons: { ...addonsOf("-3"), ...addonsOf("abc") },
    }),
    NOW,
  );
  assert.equal(none.totalCents, 4500);
});

test("the refund date is kept with a registration with no box to tick, and a paid fee canceled after it is kept", async () => {
  const reg = da.registrations;
  const early = await reg.register(mentor, "ed-open", attendee("refund@example.com", student), NOW);
  const late = await reg.register(mentor, "ed-open", attendee("kept@example.com", student), NOW);
  const db = await mf.getD1Database("DB");
  const saved = await db
    .prepare("SELECT no_refund_after, refund_policy_agreed_at FROM registration WHERE id = ?")
    .bind(early.id)
    .first<{ no_refund_after: number; refund_policy_agreed_at: number | null }>();
  // The latest early date of the meeting's fees; no agreement is asked, so none is recorded.
  assert.equal(saved?.no_refund_after, NOW + DAY);
  assert.equal(saved?.refund_policy_agreed_at, null);

  // One registration's deadline has passed when it is canceled, the other's has not.
  await db
    .prepare("UPDATE registration SET no_refund_after = ? WHERE id = ?")
    .bind(Date.now() - DAY, late.id)
    .run();
  for (const row of [early, late]) {
    await reg.markPaid(admin, row.id, { method: "check" });
    await reg.setStatus(admin, row.id, "canceled");
  }
  const rows = await reg.listForEdition(admin, "ed-open");
  const of = (id: string) => rows.find((row) => row.id === id);
  assert.equal(of(early.id)?.refundDue, true);
  assert.equal(of(early.id)?.feeKept, false);
  assert.equal(of(late.id)?.refundDue, false);
  assert.equal(of(late.id)?.feeKept, true);
  assert.ok(of(late.id)?.canceledAt);

  // Restoring clears the cancellation time.
  await reg.setStatus(admin, late.id, "active");
  assert.equal(
    (await reg.listForEdition(admin, "ed-open")).find((r) => r.id === late.id)?.canceledAt,
    null,
  );
});

test("an address held as an unverified imported contact never breaks a paid registration", async () => {
  const db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-owner', 'owner@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-imp', 'Ivy Imported', 1, 1), ('p-own', 'Owen Owner', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES ('pe-imp', 'p-imp', 'imported@example.com', 'imported', 0, 1), ('pe-own', 'p-own', 'owner@example.com', 'imported', 0, 1)",
    ),
  ]);
  const reg = da.registrations;
  const membersOf = async (personId: string) =>
    (
      await db
        .prepare("SELECT COUNT(*) AS n FROM membership WHERE person_id = ?")
        .bind(personId)
        .first<{ n: number }>()
    )?.n;

  // Someone else types the imported address: the payment records, and the contact's person gains nothing from it.
  const typed = await reg.register(
    mentor,
    "ed-open",
    attendee("imported@example.com", student),
    NOW,
  );
  await reg.markPaid(admin, typed.id, { method: "check" });
  const row = (await reg.listForEdition(admin, "ed-open")).find((r) => r.id === typed.id);
  assert.equal(row?.paymentStatus, "paid");
  assert.equal(await membersOf("p-imp"), 0);

  // The account that signs in with the address registers itself: it joins that person, and the address is proved.
  const owner: Actor = { userId: "u-owner", grants: [] } as Actor;
  const own = await reg.register(owner, "ed-open", attendee("owner@example.com", student), NOW);
  await reg.markPaid(admin, own.id, { method: "check" });
  assert.equal(await membersOf("p-own"), 1);
  const proved = await db
    .prepare("SELECT source, verified FROM person_email WHERE id = 'pe-own'")
    .first<{ source: string; verified: number }>();
  assert.deepEqual(proved, { source: "account", verified: 1 });

  // The rebuild follows the same rule as the write.
  await da.memberships.rebuild(admin);
  assert.equal(await membersOf("p-imp"), 0);
  assert.equal(await membersOf("p-own"), 1);

  // An account that filed the person before (an earlier registration of theirs under the address, on that person's
  // record) joins the record again, and proves nothing: only the owner's sign-in does.
  const columns = (
    await db.prepare("SELECT name FROM pragma_table_info('registration')").all<{ name: string }>()
  ).results.map((column) => column.name);
  const earlier: Record<string, string> = {
    id: "'r-filed'",
    edition_id: "'ed-done'",
    person_id: "'p-imp'",
    check_in_code: "NULL",
  };
  await db
    .prepare(
      `INSERT INTO registration (${columns.join(", ")}) SELECT ${columns.map((name) => earlier[name] ?? name).join(", ")} FROM registration WHERE id = ?`,
    )
    .bind(typed.id)
    .run();
  await da.memberships.rebuild(admin);
  assert.ok(((await membersOf("p-imp")) ?? 0) > 0);
  const unproved = await db
    .prepare("SELECT source, verified FROM person_email WHERE id = 'pe-imp'")
    .first<{ source: string; verified: number }>();
  assert.deepEqual(unproved, { source: "imported", verified: 0 });
});

test("an address someone typed on their own record and never confirmed gives that person no membership", async () => {
  const db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-claimed', 'claimed-own@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-claimer', 'Cara Claimer', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES ('pe-claim', 'p-claimer', 'claimed@example.com', 'account', 0, 1), ('pe-claim2', 'p-claimer', 'claimed-own@example.com', 'account', 0, 1)",
    ),
  ]);
  const reg = da.registrations;
  const members = async (personId: string) =>
    (
      await db
        .prepare("SELECT COUNT(*) AS n FROM membership WHERE person_id = ?")
        .bind(personId)
        .first<{ n: number }>()
    )?.n;

  // Someone else registers the address: the claim is not proof, so Cara gains nothing.
  const typed = await reg.register(
    mentor,
    "ed-open",
    attendee("claimed@example.com", student),
    NOW,
  );
  await reg.markPaid(admin, typed.id, { method: "check" });
  assert.equal(await members("p-claimer"), 0);

  // The account that owns the address registers itself: the claim is dropped and the owner has a record of their own.
  const owner: Actor = { userId: "u-claimed", grants: [] } as Actor;
  const own = await reg.register(
    owner,
    "ed-open",
    attendee("claimed-own@example.com", student),
    NOW,
  );
  await reg.markPaid(admin, own.id, { method: "check" });
  assert.equal(await members("p-claimer"), 0);
  const held = await db
    .prepare("SELECT person_id FROM person_email WHERE email = 'claimed-own@example.com'")
    .first<{ person_id: string }>();
  assert.notEqual(held?.person_id, "p-claimer");
  assert.equal(await members(held!.person_id), 1);
});

test("only an active registration of that meeting is checked in", async () => {
  const reg = da.registrations;
  const { id } = await reg.register(
    mentor,
    "ed-open",
    attendee("arrives@example.com", student),
    NOW,
  );
  // Another meeting's page does not reach this registration.
  await assert.rejects(reg.checkIn(admin, "ed-done", id, true), NotFoundError);
  await reg.checkIn(admin, "ed-open", id, true);
  const at = async () =>
    (await reg.listForEdition(admin, "ed-open")).find((r) => r.id === id)?.checkedInAt;
  assert.ok(await at());
  // A canceled registration is not checked in; an arrival already recorded can still be undone.
  await reg.setStatus(admin, id, "canceled");
  await reg.checkIn(admin, "ed-open", id, false);
  assert.equal(await at(), null);
  await assert.rejects(reg.checkIn(admin, "ed-open", id, true), ValidationError);
  assert.equal(await at(), null);
});

test("the public Registration Information lists the add-ons and their prices beside the fees", async () => {
  const info = await registrationInfo(da, {} as Env, await da.editions.get("spring-2027"), null);
  assert.deepEqual(
    info.meeting.addons.filter((a) => a.id === room).map((a) => [a.label, a.amount]),
    [["Hotel room", "$99.00"]],
  );
  assert.ok(info.meeting.fees.every((fee) => fee.id !== room));
  // With no payment provider set up and no instructions saved, the page says nothing about paying.
  assert.equal(info.meeting.payOnline, null);
  assert.equal(info.meeting.paymentInstructions, null);
  // With the provider's keys in place, the page names it.
  const paying = {
    PAYPAL_CLIENT_ID: "id",
    PAYPAL_CLIENT_SECRET: "secret",
    PAYPAL_WEBHOOK_ID: "hook",
  };
  const withProvider = await registrationInfo(
    da,
    paying as unknown as Env,
    await da.editions.get("spring-2027"),
    null,
  );
  assert.equal(typeof withProvider.meeting.payOnline, "string");
  const db = await mf.getD1Database("DB");
  await db
    .prepare("UPDATE edition SET payment_instructions = 'Mail a check.' WHERE slug = 'spring-2027'")
    .run();
  const edition = await da.editions.get("spring-2027");
  assert.equal(
    (await registrationInfo(da, {} as Env, edition, null)).meeting.paymentInstructions,
    "Mail a check.",
  );
  // The Event offers the fees only while registration is open.
  const { publicFacts } = await import("../app/lib/registration-info.server");
  const fees = await da.registrationCategories.listOpen(edition.id);
  assert.equal(publicFacts({ ...edition, status: "draft" }, fees).offers.length, 0);
  await db
    .prepare("UPDATE edition SET payment_instructions = NULL WHERE slug = 'spring-2027'")
    .run();
});

test("an organizer adds a walk-in after registration has closed, and it is the walk-in's own", async () => {
  const after = NOW + 30 * DAY;
  const db = await mf.getD1Database("DB");
  await db
    .prepare("UPDATE edition SET registration_closes_at = ? WHERE id = 'ed-open'")
    .bind(NOW)
    .run();
  const input = attendee("walkin@example.com", student);
  await assert.rejects(
    da.registrations.register(other, "ed-open", input, after),
    DeadlinePassedError,
  );
  await assert.rejects(
    da.registrations.register(other, "ed-open", input, after, { atDesk: true }),
    ForbiddenError,
  );
  const { id, totalCents } = await da.registrations.register(admin, "ed-open", input, after, {
    atDesk: true,
  });
  assert.equal(totalCents, 6000, "the price of the day, after the early one ended");
  assert.ok(!(await da.registrations.listMine(admin, "ed-open")).some((r) => r.id === id));
  await da.registrations.markPaid(admin, id, { method: "other", ref: "cash" });
  const row = (await da.registrations.listForEdition(admin, "ed-open")).find((r) => r.id === id);
  assert.equal(row?.paymentStatus, "paid");
  assert.equal(row?.heldByAttendee, true);
});

test("an add-on is never bought in a negative quantity, and one no longer offered is kept, not bought more of", () => {
  const fee = (id: string, kind: string, active: boolean) =>
    ({ id, kind, label: id, active, amountCents: 1000 }) as never;
  const fees = [
    fee("type", "attendance", true),
    fee("meal", "addon", true),
    fee("old", "addon", false),
  ];
  const ask = (addons: Record<string, number>, held?: number) =>
    priceSelection(
      fees,
      { categoryId: "type", addons },
      0,
      held === undefined
        ? undefined
        : ({
            categoryId: "type",
            attendanceCents: 1000,
            addons: new Map([["old", [{ quantity: held, amountCents: 1000 }]]]),
          } as never),
    ).addonError;
  assert.ok(ask({ meal: -1 }));
  assert.equal(ask({ meal: 2 }), null);
  assert.equal(ask({ old: 1 }, 1), null);
  assert.ok(ask({ old: 2 }, 1));
});
