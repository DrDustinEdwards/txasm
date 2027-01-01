import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError, getDataAccess } from "../app/lib/data-access";
import { summarizeRegistrations } from "../app/lib/registration-summary";
import { attentionTiles } from "../app/lib/admin-attention";
import { meetingTimeline, nextDeadline } from "../app/lib/meeting-timeline";
import { applyMigrations } from "./d1";
import { storageOnly } from "./miniflare-options";

// What needs a person on the admin home, counted from real rows: balance due and refunds due agree with the figures
// the Registrations page shows, each count appears only for a person who may act on it, and the reads do not grow with
// the number of meetings.
let mf: Miniflare;
let d1: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: ReturnType<typeof getDataAccess>;
let queries = 0;
const NOW = Date.UTC(2026, 11, 10, 12);
const DAY = 86_400_000;
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chairA: Actor = {
  userId: "u-chair",
  grants: [{ role: "chair", editionId: "ed-a" }],
} as Actor;
const treasurer: Actor = {
  userId: "u-tre",
  grants: [],
  areas: ["registrations", "messages"],
} as Actor;
const awardsOnly: Actor = { userId: "u-aw", grants: [], areas: ["awards"] } as Actor;
const stranger: Actor = { userId: "u-x", grants: [] } as Actor;

// Counts every statement the layer sends, so a test can say how many reads a page costs.
function counting(db: D1Database): D1Database {
  return new Proxy(db, {
    get(target, key) {
      const value = Reflect.get(target, key) as unknown;
      if (key === "prepare") {
        return (sql: string) => {
          queries += 1;
          return (value as (s: string) => unknown).call(target, sql);
        };
      }
      return typeof value === "function" ? (value as () => unknown).bind(target) : value;
    },
  });
}

before(async () => {
  mf = new (await import("miniflare")).Miniflare(storageOnly(["DB"]));
  d1 = await mf.getD1Database("DB");
  await applyMigrations(d1);
  da = getDataAccess({ DB: counting(d1 as unknown as D1Database) } as unknown as Env);
  const run = (sql: string, ...values: unknown[]) =>
    d1
      .prepare(sql)
      .bind(...values)
      .run();
  for (const id of ["u-admin", "u-chair", "u-tre", "u-rev", "u-auth"]) {
    await run(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES (?, ?, 1, 1)",
      id,
      `${id}@example.org`,
    );
  }
  const edition = (id: string, status: string, year: number, reviewDeadline: number | null) =>
    run(
      "INSERT INTO edition (id, slug, name, season, year, status, review_deadline, created_at, updated_at) VALUES (?, ?, ?, 'spring', ?, ?, ?, 1, 1)",
      id,
      `spring-${year}`,
      `${year} Spring Meeting`,
      year,
      status,
      reviewDeadline,
    );
  await edition("ed-a", "review", 2027, NOW - DAY);
  await edition("ed-b", "registration_open", 2028, null);
  await edition("ed-old", "archived", 2026, NOW - 300 * DAY);
  await run(
    "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, sort_order, created_at) VALUES ('cat-a', 'ed-a', 'attendance', 'Professional', 9500, 1, 1), ('cat-b', 'ed-b', 'attendance', 'Professional', 9500, 1, 1), ('cat-o', 'ed-old', 'attendance', 'Professional', 9500, 1, 1)",
  );
  // Registrations of meeting A, one of each case the counts tell apart. Ledger entries give the paid ones their money.
  const registration = (
    id: string,
    edId: string,
    cat: string,
    status: string,
    pay: string,
    total: number,
    balance: number | null,
    canceledAt: number | null,
    noRefundAfter: number | null,
  ) =>
    run(
      "INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, status, total_cents, payment_status, balance_cents, canceled_at, no_refund_after, revision, created_at, updated_at) VALUES (?, ?, 'u-auth', ?, 'Professional', 'Ada', ?, ?, ?, ?, ?, ?, ?, ?, 'r', 1, 1)",
      id,
      edId,
      cat,
      id,
      `${id}@example.org`,
      status,
      total,
      pay,
      balance,
      canceledAt,
      noRefundAfter,
    );
  const entry = (reg: string, edId: string, kind: string, cents: number) =>
    run(
      "INSERT INTO registration_entry (id, registration_id, edition_id, kind, amount_cents, created_at) VALUES (?, ?, ?, ?, ?, 1)",
      `${reg}-${kind}-${cents}`,
      reg,
      edId,
      kind,
      cents,
    );
  await registration("r-unpaid", "ed-a", "cat-a", "active", "unpaid", 9500, null, null, null);
  await registration("r-dearer", "ed-a", "cat-a", "active", "paid", 11500, 2000, null, null);
  await entry("r-dearer", "ed-a", "charge", 11500);
  await entry("r-dearer", "ed-a", "payment", -9500);
  await registration("r-over", "ed-a", "cat-a", "active", "paid", 4500, -500, null, null);
  await entry("r-over", "ed-a", "charge", 4500);
  await entry("r-over", "ed-a", "payment", -5000);
  await registration("r-paid", "ed-a", "cat-a", "active", "paid", 9500, null, null, null);
  await registration("r-waived", "ed-a", "cat-a", "active", "waived", 9500, null, null, null);
  // Canceled after paying, inside the refund period: owed back. Canceled after the no-refund date: the fee is kept.
  await registration("r-cancel", "ed-a", "cat-a", "canceled", "paid", 9500, null, NOW, NOW + DAY);
  await registration("r-kept", "ed-a", "cat-a", "canceled", "paid", 9500, null, NOW, NOW - DAY);
  // Canceled while its payment was in flight: the money was taken, the row never became paid.
  await registration("r-orphan", "ed-a", "cat-a", "canceled", "unpaid", 9500, null, NOW, null);
  await run(
    "INSERT INTO payment (id, edition_id, payer_id, provider, provider_order_id, amount_cents, status, created_at, updated_at) VALUES ('pay-1', 'ed-a', 'u-auth', 'paypal', 'o-1', 9500, 'completed', 1, 1), ('pay-2', 'ed-a', 'u-auth', 'paypal', 'o-2', 9500, 'duplicate', 1, 1)",
  );
  await run(
    "INSERT INTO payment_registration (payment_id, registration_id, amount_cents) VALUES ('pay-1', 'r-orphan', 9500), ('pay-2', 'r-paid', 9500)",
  );
  // Meeting B owes one registration; the archived meeting's unpaid one is not counted.
  await registration("b-unpaid", "ed-b", "cat-b", "active", "unpaid", 9500, null, null, null);
  await registration("o-unpaid", "ed-old", "cat-o", "active", "unpaid", 9500, null, null, null);
  // Abstracts of A: two with no reviewer (one withdrawn, one draft and one decided left out), one reviewed and overdue.
  const abstract = (id: string, status: string) =>
    run(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, submitted_at, created_at, updated_at) VALUES (?, 'ed-a', 'u-auth', ?, ?, 1, 1, 1)",
      id,
      id,
      status,
    );
  await abstract("a-none", "submitted");
  await abstract("a-none2", "submitted");
  await abstract("a-withdrawn", "withdrawn");
  await abstract("a-draft", "draft");
  await abstract("a-decided", "accepted");
  await abstract("a-reviewing", "under_review");
  await abstract("a-sent", "under_review");
  await run(
    "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, status, assigned_at, created_at) VALUES ('as-1', 'ed-a', 'a-reviewing', 'u-rev', 'assigned', 1, 1), ('as-2', 'ed-a', 'a-sent', 'u-rev', 'assigned', 1, 1)",
  );
  await run(
    "INSERT INTO review (id, assignment_id, edition_id, abstract_id, reviewer_id, status, submitted_at, created_at, updated_at) VALUES ('rv-1', 'as-2', 'ed-a', 'a-sent', 'u-rev', 'submitted', 1, 1, 1)",
  );
  await run(
    "INSERT INTO decision (id, edition_id, abstract_id, outcome, presentation_type, decided_by_id, decided_at, created_at, updated_at) VALUES ('d-1', 'ed-a', 'a-decided', 'accept', 'oral', 'u-chair', 1, 1, 1)",
  );
  await run(
    "INSERT INTO contact_message (id, name, email, message, created_at, handled_at) VALUES ('m-1', 'Pat', 'pat@example.org', 'Hello', 1, NULL), ('m-2', 'Quinn', 'q@example.org', 'Hi', 1, NULL), ('m-3', 'Sam', 's@example.org', 'Thanks', 1, 5)",
  );
});
after(() => mf.dispose());

test("an admin's counts are the meetings' own, and a finished meeting counts for nothing", async () => {
  const home = await da.attention.home(admin, new Date(NOW));
  const a = home.meetings.find((m) => m.editionId === "ed-a")!;
  // Unpaid and the one that grew dearer; the one paid past its price owes nothing more.
  assert.equal(a.balanceDue, 2);
  // Over-paid, canceled inside the refund period, a payment that landed on a canceled row, a second capture.
  assert.equal(a.refundsDue, 4);
  // Nobody assigned, as the Reviewers page lists them: two submitted and the accepted one; the withdrawn and the
  // draft are not waiting for a reviewer.
  assert.equal(a.noReviewer, 2);
  // One assignment unsent past the meeting's review deadline; the sent one is not overdue.
  assert.equal(a.reviewsOverdue, 1);
  // Not a draft or withdrawn and no decision recorded: the two without a reviewer and the two in review.
  assert.equal(a.undecided, 4);
  assert.deepEqual(
    home.meetings.map((m) => m.editionId),
    ["ed-a", "ed-b"],
  );
  assert.equal(home.meetings.find((m) => m.editionId === "ed-b")!.balanceDue, 1);
  // Meeting B is not in review: nothing waits on a reviewer or a decision there, and the archived one is absent.
  assert.equal(home.meetings.find((m) => m.editionId === "ed-b")!.noReviewer, 0);
  assert.equal(home.messagesWaiting, 2);
});

test("the home's counts agree with the Registrations page's own figures", async () => {
  const rows = await da.registrations.listForEdition(admin, "ed-a");
  const page = summarizeRegistrations(rows);
  const home = await da.attention.home(admin, new Date(NOW));
  const a = home.meetings.find((m) => m.editionId === "ed-a")!;
  assert.equal(a.balanceDue, page.owing);
  assert.equal(a.refundsDue, page.refundsDue);
});

test("each count shows only to a person who may act on it", async () => {
  const chair = await da.attention.home(chairA, new Date(NOW));
  assert.equal(chair.meetings.length, 1);
  // A chair of A runs its registrations and its reviews, and reads no contact messages.
  assert.equal(chair.meetings[0]!.balanceDue, 2);
  assert.equal(chair.meetings[0]!.noReviewer, 2);
  assert.equal(chair.messagesWaiting, null);

  // A treasurer with Registrations and Messages sees money for every meeting and none of the abstracts' work.
  const tre = await da.attention.home(treasurer, new Date(NOW));
  assert.deepEqual(
    tre.meetings.map((m) => [
      m.editionId,
      m.balanceDue,
      m.noReviewer,
      m.reviewsOverdue,
      m.undecided,
    ]),
    [
      ["ed-a", 2, 0, 0, 0],
      ["ed-b", 1, 0, 0, 0],
    ],
  );
  assert.equal(tre.messagesWaiting, 2);

  // An officer with Awards alone has nothing waiting; a stranger is refused.
  const awards = await da.attention.home(awardsOnly, new Date(NOW));
  assert.deepEqual(awards, { meetings: [], messagesWaiting: null });
  await assert.rejects(da.attention.home(stranger), ForbiddenError);
});

test("the home reads in a fixed number of queries however many meetings are open", async () => {
  queries = 0;
  await da.attention.home(admin, new Date(NOW));
  const before = queries;
  for (const n of [3, 4, 5, 6]) {
    await d1
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES (?, ?, ?, 'fall', ?, 'review', 1, 1)",
      )
      .bind(`ed-n${n}`, `fall-20${n}`, `Fall ${n}`, 2030 + n)
      .run();
  }
  queries = 0;
  await da.attention.home(admin, new Date(NOW));
  assert.equal(queries, before);
  assert.ok(before <= 10, `${before} queries`);
});

test("a meeting's figures are a chair's: abstracts by state and reviews sent of assigned", async () => {
  const figures = await da.attention.meetingFigures(chairA, "ed-a");
  const by = Object.fromEntries(figures.abstracts.map((row) => [row.status, row.count]));
  assert.deepEqual(by, { submitted: 2, withdrawn: 1, draft: 1, accepted: 1, under_review: 2 });
  assert.deepEqual(figures.reviews, { sent: 1, assigned: 2 });
  await assert.rejects(da.attention.meetingFigures(treasurer, "ed-a"), ForbiddenError);
  await assert.rejects(da.attention.meetingFigures(chairA, "ed-b"), ForbiddenError);
});

test("a meeting's setup counts what it has so far, for whoever may read the meeting", async () => {
  const before = await da.attention.setup(chairA, "ed-a");
  // Each row lands in one count only; a revoked role and another meeting's rows land in none.
  await d1.batch(
    [
      "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('su-t1', 'ed-a', 'Setup One', 1), ('su-t2', 'ed-a', 'Setup Two', 1), ('su-t3', 'ed-b', 'Setup Other', 1)",
      "INSERT INTO judging_item (id, edition_id, rubric, section, label, created_at) VALUES ('su-i', 'ed-a', 'poster', 'content', 'Clarity', 1)",
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('su-r', 'u-auth', 'reviewer', 'ed-a', 'active', 1), ('su-rx', 'u-tre', 'reviewer', 'ed-a', 'revoked', 1), ('su-j', 'u-auth', 'judge', 'ed-a', 'active', 1), ('su-jb', 'u-auth', 'judge', 'ed-b', 'active', 1)",
    ].map((sql) => d1.prepare(sql)),
  );
  const setup = await da.attention.setup(chairA, "ed-a");
  assert.equal(setup.fees, 1);
  assert.deepEqual(
    { ...setup, fees: 0 },
    {
      fees: 0,
      topics: before.topics + 2,
      reviewers: before.reviewers + 1,
      judges: before.judges + 1,
      rubric: before.rubric + 1,
    },
  );
  await d1.batch(
    ["abstract_category", "judging_item", "role_grant"].map((table) =>
      d1.prepare(`DELETE FROM ${table} WHERE id LIKE 'su-%'`),
    ),
  );
  await assert.rejects(da.attention.setup(chairA, "ed-b"), ForbiddenError);
});

test("the home's tiles name the page that resolves each count, worst first", async () => {
  const home = await da.attention.home(admin, new Date(NOW));
  const tiles = attentionTiles(home, { namesToReview: 3 });
  assert.deepEqual(
    tiles.map((t) => [t.label, t.count, t.to]),
    [
      ["Reviews Overdue", 1, "/admin/editions/ed-a/review?show=waiting"],
      ["Refunds Due", 4, "/admin/editions/ed-a/registrations?show=refund"],
      ["Balance Due", 2, "/admin/editions/ed-a/registrations?show=unpaid"],
      ["Balance Due", 1, "/admin/editions/ed-b/registrations?show=unpaid"],
      ["No Reviewer", 2, "/admin/editions/ed-a/review?show=none"],
      ["Decisions Waiting", 4, "/admin/editions/ed-a/decisions?show=undecided"],
      ["Messages Waiting", 2, "/admin/messages?show=waiting"],
      ["Unlinked Names", 3, "/admin/people/review"],
    ],
  );
  assert.deepEqual(attentionTiles({ meetings: [], messagesWaiting: 0 }, { namesToReview: 0 }), []);
});

test("the timeline puts the dates in order and marks exactly the next one", () => {
  const at = (days: number) => new Date(NOW + days * DAY);
  const edition = {
    registrationOpensAt: at(-30),
    registrationClosesAt: at(60),
    submissionOpensAt: at(-20),
    submissionDeadline: at(10),
    reviewDeadline: at(25),
    abstractsPublicAt: null,
    meetingStartsAt: at(90),
    meetingEndsAt: at(91),
  };
  const steps = meetingTimeline(edition, new Date(NOW));
  assert.deepEqual(
    steps.map((s) => [s.key, s.state]),
    [
      ["registrationOpens", "past"],
      ["abstractsOpen", "past"],
      ["abstractsDue", "next"],
      ["reviewsDue", "later"],
      ["registrationCloses", "later"],
      ["meetingStarts", "later"],
      ["meetingEnds", "later"],
    ],
  );
  assert.equal(nextDeadline(edition, new Date(NOW))!.key, "abstractsDue");
  // After every date has passed nothing is next, and no deadline is ahead.
  const later = new Date(NOW + 200 * DAY);
  assert.ok(meetingTimeline(edition, later).every((s) => s.state === "past"));
  assert.equal(nextDeadline(edition, later), null);
  assert.deepEqual(
    meetingTimeline({
      ...edition,
      registrationOpensAt: null,
      registrationClosesAt: null,
      submissionOpensAt: null,
      submissionDeadline: null,
      reviewDeadline: null,
      meetingStartsAt: null,
      meetingEndsAt: null,
    }),
    [],
  );
});

test("messages waiting are the ones the tile's link lists, and unlinked names cost a few plain reads", async () => {
  const all = await da.contactMessages.list(treasurer);
  const waiting = await da.contactMessages.list(treasurer, { waiting: true });
  assert.equal(all.rows.length, 3);
  assert.deepEqual(waiting.rows.map((m) => m.id).sort(), ["m-1", "m-2"]);
  assert.equal((await da.attention.home(treasurer, new Date(NOW))).messagesWaiting, 2);

  const people: Actor = { userId: "u-p", grants: [], areas: ["people"] } as Actor;
  // Officers the migrations seed are already counted; what these rows add is what the test reads.
  const seeded = await da.people.countUnlinkedNames(people);
  await d1.exec(
    "INSERT INTO branch_officer (id, section, role, name, sort_order, created_at, updated_at) VALUES " +
      "('bo-a', 'officer', 'Chair', 'Ada Example', 0, 1, 1), " +
      "('bo-b', 'officer', 'Past Chair', 'ada  EXAMPLE', 1, 1, 1), " +
      "('bo-c', 'officer', 'Treasurer', 'Grace Sample', 2, 1, 1), " +
      "('bo-d', 'officer', 'Secretary', 'A Torres', 3, 1, 1)",
  );
  const before = queries;
  // The same name printed twice counts once, and a name with only an initial is left out, as the matcher leaves it.
  assert.equal((await da.people.countUnlinkedNames(people)) - seeded, 2);
  assert.ok(queries - before <= 6, `${queries - before} reads`);
  await assert.rejects(da.people.countUnlinkedNames(treasurer), ForbiddenError);
});
