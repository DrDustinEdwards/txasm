import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  DeadlinePassedError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import { answersWindow } from "../app/lib/data-access/registration-own";
import { averageTotals } from "../app/lib/data-access/decisions";
import { renderBadgeSheets } from "../app/lib/badge-html";
import { displayName } from "../app/lib/badge-select";
import { badgeSheetById } from "../app/lib/badge-sheets";
import { receiptKind, renderReceipt } from "../app/lib/receipt-html";
import { openTestData } from "./d1";

// After registering: a registrant changes their answers until the cutoff, reads their receipt; the chair prints badges.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-r" }] } as Actor;
const owner: Actor = { userId: "u-own", grants: [] } as Actor;
const stranger: Actor = { userId: "u-x", grants: [] } as Actor;
const answers = { institution: " Texas State ", dietary: "Vegetarian", photoOk: true };
const DAY = 86_400_000;

before(async () => {
  ({ mf, da } = await openTestData());
  const db = await mf.getD1Database("DB");
  const user = (id: string) =>
    db
      .prepare("INSERT INTO user (id, email, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
      .bind(id, `${id}@example.com`, id);
  const edition = (id: string, slug: string, status: string, starts: number | null, year: number) =>
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, created_at, updated_at) VALUES (?, ?, ?, 'spring', ?, ?, ?, 1, 1)",
      )
      .bind(id, slug, `Meeting ${id}`, year, status, starts);
  const reg = (id: string, ed: string, last: string, status: string, badge: string | null) =>
    db
      .prepare(
        "INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, badge_name, email, total_cents, status, created_at, updated_at) VALUES (?, ?, 'u-own', ?, 'Student', 'Pat', ?, ?, ?, 0, ?, 1, 1)",
      )
      .bind(id, ed, `rc-${ed}`, last, badge, `${id}@example.com`, status);
  await db.batch([
    user("u-chair"),
    user("u-own"),
    user("u-x"),
    edition("ed-r", "spring-2027", "registration_open", Date.now() + 30 * DAY, 2027),
    edition("ed-p", "fall-2020", "registration_open", Date.now() - 30 * DAY, 2020),
    edition("ed-c", "winter-2021", "complete", Date.now() + 30 * DAY, 2021),
    ...["ed-r", "ed-p", "ed-c"].map((ed) =>
      db
        .prepare(
          "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES (?, ?, 'attendance', 'Student', 0, 1)",
        )
        .bind(`rc-${ed}`, ed),
    ),
    reg("r-1", "ed-r", "Zed", "active", null),
    reg("r-2", "ed-r", "Alder", "active", "Dr. Pat"),
    reg("r-3", "ed-r", "Gone", "canceled", null),
    reg("r-past", "ed-p", "Past", "active", null),
    reg("r-done", "ed-c", "Done", "active", null),
  ]);
});

after(async () => {
  await mf.dispose();
});

test("the window is open until the date set, else the meeting's start, and shut once complete", () => {
  const now = 1_000_000;
  const future = new Date(now + DAY);
  const past = new Date(now - DAY);
  assert.equal(
    answersWindow({ status: "registration_open", meetingStartsAt: future }, null, now).open,
    true,
  );
  assert.equal(
    answersWindow({ status: "registration_open", meetingStartsAt: past }, null, now).open,
    false,
  );
  assert.equal(
    answersWindow({ status: "registration_open", meetingStartsAt: past }, future, now).open,
    true,
  );
  assert.equal(
    answersWindow({ status: "registration_open", meetingStartsAt: null }, null, now).open,
    true,
  );
  assert.equal(
    answersWindow({ status: "complete", meetingStartsAt: future }, future, now).open,
    false,
  );
});

test("a registrant changes their own answers, trimmed, and nothing else", async () => {
  await da.registrationOwn.updateAnswers(owner, "r-1", answers);
  const { registration: row } = await da.registrationOwn.receipt(owner, "r-1");
  assert.equal(row.institution, "Texas State");
  assert.equal(row.dietary, "Vegetarian");
  assert.equal(row.photoOk, true);
  assert.equal(row.firstName, "Pat");
  assert.equal(row.categoryLabel, "Student");
});

test("someone else's registration, a canceled one, and one past its cutoff are refused", async () => {
  await assert.rejects(da.registrationOwn.updateAnswers(stranger, "r-1", answers), NotFoundError);
  await assert.rejects(da.registrationOwn.updateAnswers(owner, "r-3", answers), ValidationError);
  await assert.rejects(
    da.registrationOwn.updateAnswers(owner, "r-past", answers),
    DeadlinePassedError,
  );
  await assert.rejects(
    da.registrationOwn.updateAnswers(owner, "r-done", answers),
    DeadlinePassedError,
  );
});

test("a chair's date reopens the window, and only a chair sets it", async () => {
  await assert.rejects(
    da.registrationOwn.setEditsUntil(owner, "ed-p", new Date(Date.now() + DAY)),
    ForbiddenError,
  );
  const other: Actor = {
    userId: "u-chair",
    grants: [{ role: "chair", editionId: "ed-p" }],
  } as Actor;
  await da.registrationOwn.setEditsUntil(other, "ed-p", new Date(Date.now() + DAY));
  await da.registrationOwn.updateAnswers(owner, "r-past", answers);
  await da.registrationOwn.setEditsUntil(other, "ed-p", null);
  await assert.rejects(
    da.registrationOwn.updateAnswers(owner, "r-past", answers),
    DeadlinePassedError,
  );
});

test("a receipt is for the person who registered or the meeting's chair", async () => {
  assert.equal((await da.registrationOwn.receipt(chair, "r-1")).edition.id, "ed-r");
  await assert.rejects(da.registrationOwn.receipt(stranger, "r-1"), NotFoundError);
  await assert.rejects(da.registrationOwn.receipt(chair, "r-past"), NotFoundError);
});

test("badges list active registrations by surname, the badge name first, and are the chair's", async () => {
  const badges = await da.badges.list(chair, "ed-r");
  assert.deepEqual(badges.map(displayName), ["Dr. Pat", "Pat Zed"]);
  await assert.rejects(da.badges.list(stranger, "ed-r"), ForbiddenError);
  const html = renderBadgeSheets({
    meeting: "Meeting",
    sheet: badgeSheetById("avery-5390"),
    offset: { x: 0, y: 0 },
    startSlot: 1,
    cutLines: false,
    badges: [{ ...badges[0], firstName: "<b>Pat</b>", badgeName: null, qr: null }],
  });
  assert.ok(html.includes("&lt;b&gt;Pat&lt;/b&gt;") && !html.includes("<b>Pat</b>"));
});

test("a receipt page says Invoice while unpaid and Receipt once paid", async () => {
  const { registration, edition } = await da.registrationOwn.receipt(owner, "r-1");
  const base = {
    organization: "The Branch",
    contactEmail: null,
    meeting: edition.name,
    meetingDates: null,
    paymentInstructions: null,
  };
  assert.match(renderReceipt({ ...base, registration }), /Invoice/);
  assert.match(
    renderReceipt({
      ...base,
      registration: { ...registration, paymentStatus: "paid", paidAt: new Date() },
    }),
    /Receipt/,
  );
});

test("a refunded, canceled or waived registration gets a receipt that never asks for payment", async () => {
  const { registration, edition } = await da.registrationOwn.receipt(owner, "r-1");
  const base = {
    organization: "The Branch",
    contactEmail: null,
    meeting: edition.name,
    meetingDates: null,
    paymentInstructions: "Mail a check to the treasurer.",
  };
  const reg = { ...registration, totalCents: 15000, currency: "usd" };
  const page = (over: Partial<typeof reg>) =>
    renderReceipt({ ...base, registration: { ...reg, ...over } });

  const invoice = page({ paymentStatus: "unpaid", status: "active" });
  assert.match(invoice, /<h1>Invoice<\/h1>/);
  assert.match(invoice, /Total due/);
  assert.match(invoice, /Mail a check/);
  // The branch's logo heads it, and the refund date is on it only when the registration has one.
  assert.match(invoice, /txasm-logo\.svg/);
  assert.doesNotMatch(invoice, /not refunded/);
  assert.match(
    page({ noRefundAfter: new Date(Date.UTC(2027, 2, 6, 18)) }),
    /Registration fees are not refunded after March 6, 2027/,
  );

  // What was paid and returned, not the total as it stands now.
  const refunded = page({
    paymentStatus: "refunded",
    status: "canceled",
    totalCents: 6000,
    paymentsCents: 15000,
    receivedCents: 0,
  });
  assert.match(refunded, /<h1>Receipt<\/h1>/);
  assert.match(refunded, /<td>Refunded<\/td><td class="amount">\$150\.00<\/td>/);
  assert.match(refunded, /<td>Total paid<\/td><td class="amount">\$150\.00<\/td>/);
  assert.doesNotMatch(refunded, /Total due|Mail a check/);

  // An invoice asks for what is still owed, and a canceled registration's payment is owed back.
  const partly = page({ paymentStatus: "unpaid", balanceCents: 9000, waivedCents: 6000 });
  assert.match(partly, /<td>Waived<\/td><td class="amount">\$60\.00<\/td>/);
  assert.match(partly, /<td>Total due<\/td><td class="amount">\$90\.00<\/td>/);
  const late = { paymentStatus: "unpaid", status: "canceled", receivedCents: 15000 } as const;
  assert.match(
    page({ ...late, refundOwedCents: 15000 }),
    /<td>Owed back to you<\/td><td class="amount">\$150\.00<\/td>/,
  );

  const canceled = page({ paymentStatus: "unpaid", status: "canceled" });
  assert.match(canceled, /<h1>Receipt<\/h1>/);
  assert.match(canceled, /<td>Total due<\/td><td class="amount">\$0\.00<\/td>/);
  assert.doesNotMatch(canceled, /Mail a check/);

  const waived = page({ paymentStatus: "waived" });
  assert.match(waived, /<td>No charge<\/td><td class="amount">\$0\.00<\/td>/);
  assert.doesNotMatch(waived, /Total paid|\$150\.00<\/td><\/tr><\/tfoot>/);

  assert.equal(
    receiptKind({ status: "active", paymentStatus: "unpaid", totalCents: 5, balanceCents: null }),
    "invoice",
  );
  assert.equal(
    receiptKind({
      status: "canceled",
      paymentStatus: "refunded",
      totalCents: 5,
      balanceCents: null,
    }),
    "refunded",
  );
});

test("an abstract's average score is the mean of its review totals", () => {
  const means = averageTotals([
    { abstractId: "a", total: 10 },
    { abstractId: "a", total: 7 },
    { abstractId: "b", total: 4 },
  ]);
  assert.equal(means.get("a"), 8.5);
  assert.equal(means.get("b"), 4);
  assert.equal(means.get("c"), undefined);
});
