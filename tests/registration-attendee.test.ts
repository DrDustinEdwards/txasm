import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, NotFoundError, ValidationError } from "../app/lib/data-access";
import { openTestData } from "./d1";

// A person another account registered (a student their professor registered) sees the registration when it is for an
// address they have proved: the one they sign in with, or one confirmed on their record. They answer for themselves
// and nothing else: the account that made it pays for it, changes it and cancels it.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const ED = "ed-att";
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const prof: Actor = { userId: "u-prof", grants: [] } as Actor;
const student: Actor = { userId: "u-student", grants: [] } as Actor;
const stranger: Actor = { userId: "u-stranger", grants: [] } as Actor;
const claimant: Actor = { userId: "u-claimant", grants: [] } as Actor;
const confirmed: Actor = { userId: "u-confirmed", grants: [] } as Actor;
let fee = "";
let forStudent = "";
let forConfirmed = "";
let forClaimant = "";

const open = (orderId: string) => async () => ({
  provider: "paypal" as const,
  orderId,
  approveUrl: `https://pay.example/${orderId}`,
});
const answers = { institution: "Texas State", badgeName: "Sam", photoOk: true };

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  const user = (id: string, email: string, name: string) =>
    db
      .prepare("INSERT INTO user (id, email, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
      .bind(id, email, name);
  await db.batch([
    user("u-admin", "admin@example.com", "Admin"),
    user("u-prof", "prof@example.com", "Prof Quill"),
    user("u-student", "student@example.com", "Sam Student"),
    user("u-stranger", "stranger@example.com", "Someone Else"),
    user("u-claimant", "claimant@example.com", "Claim Ant"),
    user("u-confirmed", "confirmed@example.com", "Con Firmed"),
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, created_at, updated_at) VALUES (?, ?, 'Attendee meeting', 'spring', 2027, 'registration_open', ?, 1, 1)",
      )
      .bind(ED, ED, Date.now() + 30 * 86_400_000),
    // The confirmed person has a second address on their record, confirmed; the claimant's is imported and unverified.
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-conf', 'Con Firmed', 1, 1), ('p-claim', 'Claim Ant', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES ('pe-1', 'p-conf', 'confirmed@example.com', 'record', 0, 1), ('pe-2', 'p-conf', 'confirmed.home@example.org', 'account', 1, 1), ('pe-3', 'p-claim', 'claimant@example.com', 'record', 0, 1), ('pe-4', 'p-claim', 'claim.old@example.org', 'imported', 0, 1)",
    ),
  ]);
  fee = (
    await da.registrationCategories.create(admin, ED, {
      kind: "attendance",
      label: "Student",
      amountCents: 2500,
    })
  ).id;
  const register = (email: string) =>
    da.registrations.register(prof, ED, {
      categoryId: fee,
      firstName: "Sam",
      lastName: "Student",
      email,
      photoOk: true,
    });
  forStudent = (await register("student@example.com")).id;
  forConfirmed = (await register("confirmed.home@example.org")).id;
  forClaimant = (await register("claim.old@example.org")).id;
});

after(() => mf.dispose());

test("the person it is for sees it, with who made it and their own check-in code", async () => {
  const [mine] = await da.checkIn.forMe(student, ED);
  assert.equal(mine.id, forStudent);
  assert.equal(mine.registrantName, "Prof Quill");
  assert.equal(mine.categoryLabel, "Student");
  assert.equal(mine.paymentStatus, "unpaid");
  assert.match(mine.checkInCode, /^[A-Z0-9]{10}$/);
  // The same code the registrant's own list shows for it.
  assert.equal(
    (await da.checkIn.mine(prof, ED)).find((r) => r.id === forStudent)?.checkInCode,
    mine.checkInCode,
  );
  // The registrant is not shown their own registration as one made for them.
  assert.deepEqual(await da.checkIn.forMe(prof, ED), []);
});

test("an address confirmed on their record counts; a stranger, and an unconfirmed imported address, see nothing", async () => {
  assert.deepEqual(
    (await da.checkIn.forMe(confirmed, ED)).map((r) => r.id),
    [forConfirmed],
  );
  assert.deepEqual(await da.checkIn.forMe(stranger, ED), []);
  // The claimant's record lists the address, but nobody confirmed it: it is only a claim.
  assert.deepEqual(await da.checkIn.forMe(claimant, ED), []);
  await assert.rejects(
    da.registrationOwn.updateAnswers(claimant, forClaimant, answers),
    NotFoundError,
  );
  // Once it is confirmed, it is theirs.
  await db.prepare("UPDATE person_email SET verified = 1 WHERE id = 'pe-4'").run();
  assert.deepEqual(
    (await da.checkIn.forMe(claimant, ED)).map((r) => r.id),
    [forClaimant],
  );
  await db.prepare("UPDATE person_email SET verified = 0 WHERE id = 'pe-4'").run();
  assert.deepEqual(await da.checkIn.forMe(claimant, ED), []);
});

test("a canceled registration is no longer shown to the person it was for", async () => {
  const gone = await da.registrations.register(prof, ED, {
    categoryId: fee,
    firstName: "Sam",
    lastName: "Student",
    email: "confirmed@example.com",
    photoOk: true,
  });
  assert.equal((await da.checkIn.forMe(confirmed, ED)).length, 2);
  await da.registrations.cancelMine(prof, gone.id);
  assert.deepEqual(
    (await da.checkIn.forMe(confirmed, ED)).map((r) => r.id),
    [forConfirmed],
  );
});

test("they answer for themselves while the window is open, and nothing else is theirs", async () => {
  await da.registrationOwn.updateAnswers(student, forStudent, answers);
  const { registration } = await da.registrationOwn.receipt(prof, forStudent);
  assert.equal(registration.institution, "Texas State");
  assert.equal(registration.badgeName, "Sam");
  // A stranger cannot answer for them; once the window shuts, the attendee cannot either.
  await assert.rejects(
    da.registrationOwn.updateAnswers(stranger, forStudent, answers),
    NotFoundError,
  );
  await db
    .prepare("UPDATE edition SET meeting_starts_at = ? WHERE id = ?")
    .bind(Date.now() - 86_400_000, ED)
    .run();
  await assert.rejects(
    da.registrationOwn.updateAnswers(student, forStudent, answers),
    /no longer be changed/,
  );
  await db
    .prepare("UPDATE edition SET meeting_starts_at = ? WHERE id = ?")
    .bind(Date.now() + 30 * 86_400_000, ED)
    .run();

  // No receipt, no change, no cancel, no pay, no hand-over: those stay with the account that made it.
  await assert.rejects(da.registrationOwn.receipt(student, forStudent), NotFoundError);
  await assert.rejects(da.registrations.cancelMine(student, forStudent), NotFoundError);
  await assert.rejects(da.registrationChanges.options(student, forStudent), NotFoundError);
  await assert.rejects(
    da.registrationChanges.change(student, forStudent, { categoryId: fee, addons: { x: 1 } }),
    NotFoundError,
  );
  await assert.rejects(
    da.registrationChanges.handOver(student, forStudent, {
      firstName: "A",
      lastName: "B",
      email: "ab@example.com",
    }),
    NotFoundError,
  );
  await assert.rejects(
    da.payments.start(student, ED, open("O-att")),
    (e) => e instanceof ValidationError && /nothing to pay/.test(e.message),
  );
  assert.equal((await da.checkIn.forMe(student, ED))[0].paymentStatus, "unpaid");
});
