import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError, getRetention } from "../app/lib/data-access";
import { registrationFor } from "../app/lib/data-access/presenters";
import { remindOpenWork, remindPresenters } from "../app/lib/outreach.server";
import { openTestData } from "./d1";

// Mail to presenters, reviewers and judges: who has not registered, who has not finished, and the log of what was sent.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
const env = { BETTER_AUTH_URL: "https://example.org" } as unknown as Env;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-o" }] } as Actor;
const otherChair: Actor = {
  userId: "u-other",
  grants: [{ role: "chair", editionId: "ed-x" }],
} as Actor;
const edition = { id: "ed-o", name: "Sample meeting", slug: "spring-2027", reviewDeadline: null };

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  const user = (id: string, email: string, name: string) =>
    db
      .prepare("INSERT INTO user (id, email, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
      .bind(id, email, name);
  await db.batch([
    user("u-chair", "chair@example.com", "Chair"),
    user("u-other", "other@example.com", "Other"),
    user("u-r1", "r1@example.com", "Rita Reviewer"),
    user("u-r2", "r2@example.com", "Ron Reviewer"),
    user("u-j1", "j1@example.com", "Jo Judge"),
    user("u-s", "submitter@example.com", "Sam Submitter"),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-o', 'spring-2027', 'Sample meeting', 'spring', 2027, 'review', 1, 1), ('ed-x', 'fall-2027', 'Other meeting', 'fall', 2027, 'review', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES ('rc', 'ed-o', 'attendance', 'Student', 0, 1)",
    ),
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-ann', 'Ann Author', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, created_at) VALUES ('pe1', 'p-ann', 'ann@work.example', 1), ('pe2', 'p-ann', 'ann@home.example', 1)",
    ),
    // Four accepted abstracts, one withdrawn, one not accepted.
    db.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, code, created_at, updated_at) VALUES ('a1', 'ed-o', 'u-s', 'By email', 'accepted', 'A1', 1, 1), ('a2', 'ed-o', 'u-s', 'By person', 'accepted', 'A2', 1, 1), ('a3', 'ed-o', 'u-s', 'Canceled one', 'accepted', 'A3', 1, 1), ('a4', 'ed-o', 'u-s', 'Nobody marked', 'accepted', 'A4', 1, 1), ('a5', 'ed-o', 'u-s', 'Rejected', 'rejected', NULL, 1, 1), ('a6', 'ed-o', 'u-s', 'Withdrawn', 'withdrawn', NULL, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, email, person_id, ordinal, is_presenting, created_at) VALUES ('au1', 'a1', 'Bea', 'Bell', 'Bea@Example.com', NULL, 1, 1, 1), ('au2', 'a2', 'Ann', 'Author', 'ann@work.example', 'p-ann', 1, 1, 1), ('au3', 'a3', 'Cal', 'Cole', 'cal@example.com', NULL, 1, 1, 1), ('au5', 'a5', 'Rex', 'Reject', 'rex@example.com', NULL, 1, 1, 1)",
    ),
    // Bea registered under her address; Ann registered with her other address, on the same person; Cal canceled.
    db.prepare(
      "INSERT INTO registration (id, edition_id, registered_by_id, person_id, category_id, category_label, first_name, last_name, email, total_cents, status, created_at, updated_at) VALUES ('r-bea', 'ed-o', 'u-s', NULL, 'rc', 'Student', 'Bea', 'Bell', 'bea@example.com', 0, 'active', 1, 1), ('r-ann', 'ed-o', 'u-s', 'p-ann', 'rc', 'Student', 'Ann', 'A', 'ann@home.example', 0, 'active', 1, 1), ('r-cal', 'ed-o', 'u-s', NULL, 'rc', 'Student', 'Cal', 'Cole', 'cal@example.com', 0, 'canceled', 1, 1)",
    ),
    // Reviewers: r1 has two open and one sent; r2 holds an assignment whose grant was revoked.
    db.prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g1', 'u-r1', 'reviewer', 'ed-o', 'active', 1), ('g2', 'u-r2', 'reviewer', 'ed-o', 'revoked', 1), ('g3', 'u-j1', 'judge', 'ed-o', 'active', 1)",
    ),
    db.prepare(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('ra1', 'ed-o', 'a1', 'u-r1', 1, 1), ('ra2', 'ed-o', 'a2', 'u-r1', 1, 1), ('ra3', 'ed-o', 'a3', 'u-r1', 1, 1), ('ra4', 'ed-o', 'a4', 'u-r2', 1, 1), ('ra5', 'ed-o', 'a6', 'u-r1', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO review (id, assignment_id, edition_id, abstract_id, reviewer_id, status, created_at, updated_at) VALUES ('rv3', 'ra3', 'ed-o', 'a3', 'u-r1', 'submitted', 1, 1), ('rv2', 'ra2', 'ed-o', 'a2', 'u-r1', 'draft', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO judge_assignment (id, edition_id, abstract_id, judge_id, created_at, updated_at) VALUES ('ja1', 'ed-o', 'a1', 'u-j1', 1, 1), ('ja2', 'ed-o', 'a2', 'u-j1', 1, 1)",
    ),
    // a1 and a2 are talks; a4 is not yet set as oral or poster, so it has no sheet to be open. ja2 is scored.
    db.prepare("UPDATE abstract SET format = 'oral' WHERE id IN ('a1', 'a2')"),
    db.prepare(
      "UPDATE abstract SET in_competition = 1, level = 'graduate' WHERE id IN ('a1', 'a2', 'a4')",
    ),
    db.prepare(
      "INSERT INTO judge_assignment (id, edition_id, abstract_id, judge_id, created_at, updated_at) VALUES ('ja4', 'ed-o', 'a4', 'u-j1', 1, 1)",
    ),
    db.prepare("UPDATE judge_assignment SET submitted_at = 5 WHERE id = 'ja2'"),
    db.prepare(
      "INSERT INTO judging_item (id, edition_id, rubric, section, label, sort_order, created_at) VALUES ('ji1', 'ed-o', 'oral', 'talk', 'Sample item', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO judging_score (assignment_id, item_id, score) VALUES ('ja2', 'ji1', 3)",
    ),
  ]);
});
after(() => mf.dispose());

const reg = (over: object) => ({
  id: "r",
  status: "active" as const,
  paymentStatus: "unpaid" as const,
  email: "x@example.com",
  personId: null,
  ...over,
});

test("a registration counts for a presenter by person, by address, or by another address on file", () => {
  const none = new Set<string>();
  assert.equal(
    registrationFor({ personId: "p", email: null }, none, [reg({ personId: "p" })])?.id,
    "r",
  );
  assert.equal(
    registrationFor({ personId: null, email: "X@Example.com " }, none, [reg({})])?.id,
    "r",
  );
  assert.equal(
    registrationFor({ personId: "p", email: "a@b.example" }, new Set(["x@example.com"]), [reg({})])
      ?.id,
    "r",
  );
  assert.equal(registrationFor({ personId: null, email: "y@example.com" }, none, [reg({})]), null);
});

test("a canceled or refunded registration does not count", () => {
  const same = { personId: null, email: "x@example.com" };
  assert.equal(registrationFor(same, new Set(), [reg({ status: "canceled" })]), null);
  assert.equal(registrationFor(same, new Set(), [reg({ paymentStatus: "refunded" })]), null);
  assert.equal(registrationFor(same, new Set(), [reg({ paymentStatus: "waived" })])?.id, "r");
});

test("presenters are listed for accepted abstracts only, each with the registration that counts", async () => {
  const rows = await da.presenters.listForEdition(chair, "ed-o");
  assert.deepEqual(
    rows.map((r) => [r.code, r.presenters.map((p) => [p.name, p.registrationId])]),
    [
      ["A1", [["Bea Bell", "r-bea"]]],
      ["A2", [["Ann Author", "r-ann"]]],
      ["A3", [["Cal Cole", null]]],
      // Nobody is marked as presenting, so the submitter is taken to present it.
      ["A4", [["Sam Submitter", null]]],
    ],
  );
});

test("a presenter with no printed address is written to at the preferred one, then a confirmed one", async () => {
  const db = await mf.getD1Database("DB");
  const reached = async () =>
    (await da.presenters.listForEdition(chair, "ed-o")).find((r) => r.code === "A2")!.presenters[0]!
      .email;
  const mark = (id: string, preferred: number, verified: number) =>
    db
      .prepare("UPDATE person_email SET preferred = ?, verified = ? WHERE id = ?")
      .bind(preferred, verified, id)
      .run();
  await db.prepare("UPDATE author SET email = NULL WHERE id = 'au2'").run();
  await db.prepare("UPDATE person_email SET created_at = 2 WHERE id = 'pe2'").run();
  await mark("pe1", 0, 0);
  await mark("pe2", 1, 1);
  assert.equal(await reached(), "ann@home.example");
  await mark("pe2", 0, 1);
  assert.equal(await reached(), "ann@home.example");
  await mark("pe2", 0, 0);
  assert.equal(await reached(), "ann@work.example");
  // An address somebody only typed for her, never proved, is not one she is written to at.
  await db.prepare("UPDATE person_email SET source = 'imported' WHERE id = 'pe1'").run();
  assert.equal(await reached(), "ann@home.example");
  await db.prepare("UPDATE person_email SET source = 'imported' WHERE id = 'pe2'").run();
  assert.equal(await reached(), null);
  await db.prepare("UPDATE person_email SET source = 'record'").run();
  await db.prepare("UPDATE author SET email = 'ann@work.example' WHERE id = 'au2'").run();
});

test("only a chair of the meeting reads who has registered", async () => {
  await assert.rejects(da.presenters.listForEdition(otherChair, "ed-o"), ForbiddenError);
  await assert.rejects(
    da.presenters.listForEdition({ userId: "u-r1", grants: [] } as Actor, "ed-o"),
    ForbiddenError,
  );
});

test("reminding presenters mails each unregistered one once and logs every send", async () => {
  const first = await remindPresenters(env, da, chair, edition, {
    subject: "Register",
    message: "Please.",
  });
  assert.match(first.summary, /2 not sent/);
  const log = await da.emailLog.list(chair, "ed-o", { kinds: ["presenter_reminder"] });
  assert.deepEqual(log.map((r) => [r.toEmail, r.outcome, r.subject]).sort(), [
    ["cal@example.com", "not_configured", "Register"],
    ["submitter@example.com", "not_configured", "Register"],
  ]);
  assert.equal(
    (await da.emailLog.lastRun(chair, "ed-o", "presenter_reminder"))?.outcome,
    "not_configured",
  );
});

test("the sent log is a chair's to read and write, for their own meeting", async () => {
  await assert.rejects(da.emailLog.list(otherChair, "ed-o"), ForbiddenError);
  await assert.rejects(da.emailLog.lastRun(otherChair, "ed-o", "decision"), ForbiddenError);
  await assert.rejects(
    da.emailLog.record(otherChair, [
      {
        editionId: "ed-o",
        kind: "decision",
        toEmail: "a@b.example",
        subject: "s",
        outcome: "sent",
      },
    ]),
    ForbiddenError,
  );
});

test("a reviewer's open work is what is not sent, for a reviewer who still holds the role", async () => {
  // Only an abstract still in review is owed a review: a decided one (accepted, here) is not reminded about.
  await db.prepare("UPDATE abstract SET status = 'under_review' WHERE id IN ('a1', 'a3')").run();
  assert.deepEqual(
    (await da.reminders.openWork(chair, "ed-o", "reviewer")).map((w) => w.open.map((o) => o.title)),
    [["By email"]],
  );
  await db.prepare("UPDATE abstract SET status = 'under_review' WHERE id = 'a2'").run();
  const work = await da.reminders.openWork(chair, "ed-o", "reviewer");
  // r1: a1 (no review yet) and a2 (a draft); a3 is sent, a6 withdrawn; r2's grant is revoked.
  assert.deepEqual(
    work.map((w) => [w.email, w.open.map((o) => o.title)]),
    [["r1@example.com", ["By email", "By person"]]],
  );
  await assert.rejects(da.reminders.openWork(otherChair, "ed-o", "reviewer"), ForbiddenError);
});

test("a judge's open work is the sheets still to score, leaving out a presentation with no format", async () => {
  // The cases above put these back in review; judges score accepted ones.
  const status = (value: string) =>
    db.prepare("UPDATE abstract SET status = ? WHERE id IN ('a1', 'a2')").bind(value).run();
  await status("accepted");
  const work = await da.reminders.openWork(chair, "ed-o", "judge");
  await status("under_review");
  assert.deepEqual(
    work.map((w) => [w.email, w.open.map((o) => o.title)]),
    [["j1@example.com", ["By email"]]],
  );
});

test("an abstract a chair wrote is left out of their reminder list", async () => {
  await db
    .prepare(
      "INSERT INTO author (id, abstract_id, user_id, first_name, last_name, email, ordinal, is_presenting, created_at) VALUES ('au-c', 'a1', 'u-chair', 'Chair', 'Person', 'chair@example.com', 2, 0, 1)",
    )
    .run();
  const work = await da.reminders.openWork(chair, "ed-o", "reviewer");
  assert.deepEqual(
    work.map((w) => w.open.map((o) => o.title)),
    [["By person"]],
  );
});

test("reminding reviewers logs the send and shows when it last ran", async () => {
  assert.equal(await da.emailLog.lastRun(chair, "ed-o", "reviewer_reminder"), null);
  const sent = await remindOpenWork(env, da, chair, edition, "reviewer", "Thank you.");
  assert.match(sent.summary, /1 not sent/);
  const run = await da.emailLog.lastRun(chair, "ed-o", "reviewer_reminder");
  assert.equal(run?.outcome, "not_configured");
  const [row] = await da.emailLog.list(chair, "ed-o", { kinds: ["reviewer_reminder"] });
  assert.match(row?.subject ?? "", /1 review still open/);
});

test("the daily prune deletes mail logged more than 12 months ago", async () => {
  const now = new Date("2029-06-01T00:00:00Z");
  // Its own rows: the log is emptied first, and rows on both sides of the 12-month line are put in.
  await db.prepare("DELETE FROM sent_email").run();
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 12);
  const row = db.prepare(
    "INSERT INTO sent_email (id, edition_id, kind, to_email, subject, outcome, created_at) VALUES (?, 'ed-o', 'decision', 'a@b.example', 's', 'sent', ?)",
  );
  await db.batch([
    row.bind("old", now.getTime() - 400 * 86_400_000),
    row.bind("just-over", cutoff.getTime() - 1),
    row.bind("on-the-line", cutoff.getTime()),
    row.bind("eleven-months", now.getTime() - 330 * 86_400_000),
    row.bind("new", now.getTime()),
  ]);
  const done = await getRetention({ DB: db } as unknown as Env).prune(now);
  assert.equal(done.mail, 2);
  const left = await db.prepare("SELECT id FROM sent_email ORDER BY id").all<{ id: string }>();
  assert.deepEqual(
    left.results.map((r: { id: string }) => r.id),
    ["eleven-months", "new", "on-the-line"],
  );
});

test("the sent log takes a whole batch of forty, past one statement's limit", async () => {
  const before = (
    await da.emailLog.list(chair, "ed-o", { kinds: ["presenter_reminder"], limit: 500 })
  ).length;
  await da.emailLog.record(
    chair,
    Array.from({ length: 40 }, (_, i) => ({
      editionId: "ed-o",
      kind: "presenter_reminder" as const,
      toEmail: `many${i}@example.com`,
      subject: "s",
      outcome: "sent" as const,
    })),
  );
  const after = (
    await da.emailLog.list(chair, "ed-o", { kinds: ["presenter_reminder"], limit: 500 })
  ).length;
  assert.equal(after - before, 40);
});

test("presenters load for a meeting with more linked authors than one statement can bind", async () => {
  const people = Array.from({ length: 120 }, (_, i) => i);
  const run = async (sql: (i: number) => string) => {
    for (let i = 0; i < people.length; i += 20) {
      await db.batch(people.slice(i, i + 20).map((n) => db.prepare(sql(n))));
    }
  };
  await db
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-big', 'fall-2031', 'Big meeting', 'fall', 2031, 'review', 1, 1)",
    )
    .run();
  await run(
    (i) =>
      `INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('pb${i}', 'Person ${i}', 1, 1)`,
  );
  await run(
    (i) =>
      `INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('ab${i}', 'ed-big', 'u-s', 'T ${i}', 'accepted', 1, 1)`,
  );
  await run(
    (i) =>
      `INSERT INTO author (id, abstract_id, first_name, last_name, email, person_id, ordinal, is_presenting, created_at) VALUES ('aub${i}', 'ab${i}', 'P', 'N${i}', 'pb${i}@example.com', 'pb${i}', 1, 1, 1)`,
  );
  const admin = { userId: "u-chair", grants: [{ role: "admin", editionId: null }] } as Actor;
  assert.equal((await da.presenters.listForEdition(admin, "ed-big")).length, 120);
});

// The site's own notices: one mail to the account that did the thing, logged under the meeting with no sender.
test("a notice goes to the account's own address and is logged under its meeting", async () => {
  const { notifyAbstract, notifyRegistration, notifyRole } =
    await import("../app/lib/notify.server");
  const sent: Array<{ to: string; subject: string; text: string; html: string }> = [];
  const on = {
    ...env,
    DB: db,
    EMAIL_ENABLED: "true",
    EMAIL_FROM: "no-reply@example.org",
    SEND_EMAIL: { send: async (m: (typeof sent)[number]) => void sent.push(m) },
  } as unknown as Env;
  await notifyAbstract(on, "a1", "submitted");
  await notifyAbstract(on, "a6", "withdrawn");
  await notifyRegistration(on, "r-bea", "registered");
  await notifyRegistration(on, "r-cal", "canceled");
  await notifyRole(on, { editionId: "ed-o", email: "R1@example.com", role: "reviewer" });
  // An id that names nothing sends nothing and does not throw.
  await notifyAbstract(on, "missing", "submitted");
  assert.deepEqual(
    sent.map((m) => [m.to, m.subject]),
    [
      ["submitter@example.com", "Your abstract for Sample meeting was submitted"],
      ["submitter@example.com", "Your abstract for Sample meeting was withdrawn"],
      // The account that registered Bea, not the address typed for her.
      ["submitter@example.com", "Registered for Sample meeting"],
      ["submitter@example.com", "Registration canceled for Sample meeting"],
      ["r1@example.com", "You are a reviewer for Sample meeting"],
    ],
  );
  assert.match(sent[0].text, /"By email" for Sample meeting was submitted/);
  assert.match(sent[0].text, /https:\/\/example\.org\/my\/abstracts/);
  assert.match(sent[2].text, /Bea Bell is registered for Sample meeting \(Student\)/);
  assert.match(sent[4].text, /https:\/\/example\.org\/review/);
  // The HTML part is the sign-in mail's layout: the subject as its heading, the words, and the link as a button.
  assert.match(sent[0].html, /<h1[^>]*>Your abstract for Sample meeting was submitted<\/h1>/);
  assert.match(sent[0].html, /&quot;By email&quot; for Sample meeting was submitted/);
  assert.match(
    sent[0].html,
    /href="https:\/\/example\.org\/my\/abstracts"[^>]*>\s*Open My Abstracts/,
  );
  assert.match(sent[4].html, /Open My Reviews/);
  const logged = await db
    .prepare(
      "SELECT kind, outcome, sent_by_id FROM sent_email WHERE edition_id = 'ed-o' AND kind IN ('abstract', 'registration', 'role') ORDER BY kind",
    )
    .all<{ kind: string; outcome: string; sent_by_id: string | null }>();
  assert.deepEqual(
    logged.results.map((r: { kind: string; outcome: string; sent_by_id: string | null }) => [
      r.kind,
      r.outcome,
      r.sent_by_id,
    ]),
    [
      ["abstract", "sent", null],
      ["abstract", "sent", null],
      ["registration", "sent", null],
      ["registration", "sent", null],
      ["role", "sent", null],
    ],
  );
});

// While mail is off a notice is still in the log, marked as not sent, and a fault in a notice never reaches the caller.
test("a notice while email is off is logged as not sent, and a fault is swallowed", async () => {
  const { notifyRegistration } = await import("../app/lib/notify.server");
  const off = { ...env, DB: db } as unknown as Env;
  await notifyRegistration(off, "r-ann", "paid");
  const row = await db
    .prepare(
      "SELECT outcome, subject FROM sent_email WHERE kind = 'registration' AND outcome = 'not_configured'",
    )
    .first<{ outcome: string; subject: string }>();
  assert.equal(row?.subject, "Payment recorded for Sample meeting");
  await assert.doesNotReject(notifyRegistration({ ...env } as unknown as Env, "r-ann", "paid"));
});
