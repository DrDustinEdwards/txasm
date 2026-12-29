import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { resetDb } from "@dustinedwards/devkit/d1";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  AlreadyExistsError,
  DeadlinePassedError,
  getDataAccess,
  ValidationError,
} from "../app/lib/data-access";
import { awardFits, fromDescription } from "../app/lib/award-competition";
import { resultGroups } from "../app/lib/data-access/judging-groups";
import { openTestData } from "./d1";

// Rules of abstracts, reviews, judging, and awards that the 2026-12-24 Mythos audit found missing. Each case starts from one
// meeting with two undergraduate posters by the same presenter (p1, p2), a talk (t1), a judge, and two reviewers.
let mf: Miniflare;
let d1: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const ED = "ed";
const as = (userId: string, role?: string, editionId: string | null = ED) =>
  ({ userId, grants: role ? [{ role, editionId }] : [] }) as Actor;
const admin = as("u-admin", "admin", null);
const chair = as("u-chair", "chair");
const author = as("u-author");
const judge = as("j1", "judge");
const run = (...statements: string[]) => d1.batch(statements.map((sql) => d1.prepare(sql)));
const poster = (level: string) =>
  `Recognizes outstanding Poster Presentation of ${level} research.`;
/** A judge's sent sheet for an entry, straight into the tables. */
const scored = (abstractId: string) =>
  run(
    `INSERT INTO judge_assignment (id, edition_id, abstract_id, judge_id, submitted_at, created_at, updated_at) VALUES ('ja-${abstractId}', '${ED}', '${abstractId}', 'j1', 1, 1, 1)`,
    `INSERT INTO judging_score (assignment_id, item_id, score) VALUES ('ja-${abstractId}', 'item', 3)`,
  );
const close = () => da.judging.setClosed(chair, ED, true);

before(async () => {
  ({ mf, da } = await openTestData());
  d1 = await mf.getD1Database("DB");
});
after(() => mf.dispose());

beforeEach(async () => {
  await resetDb(d1);
  await run(
    "INSERT INTO user (id, email, name, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 'Admin', 1, 1), ('u-chair', 'chair@example.com', 'Chair', 1, 1), ('u-author', 'author@example.com', 'Author', 1, 1), ('j1', 'j1@example.com', 'Judge', 1, 1), ('r1', 'r1@example.com', 'Reviewer One', 1, 1), ('r2', 'r2@example.com', 'Reviewer Two', 1, 1)",
    `INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('${ED}', 'spring-2027', 'Sample meeting', 'spring', 2027, 'scheduled', 1, 1)`,
    `INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g1', 'j1', 'judge', '${ED}', 'active', 1)`,
    `INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('virus', '${ED}', 'Virology', 1), ('soil', '${ED}', 'Environmental Microbiology', 1)`,
    `INSERT INTO abstract (id, edition_id, submitter_id, title, level, format, category_id, status, in_competition, created_at, updated_at) VALUES ('p1', '${ED}', 'u-author', 'P1', 'undergraduate', 'poster', 'virus', 'accepted', 1, 1, 1), ('p2', '${ED}', 'u-author', 'P2', 'undergraduate', 'poster', 'soil', 'accepted', 1, 1, 1), ('t1', '${ED}', 'u-author', 'T1', 'graduate', 'oral', 'soil', 'accepted', 1, 1, 1)`,
    "INSERT INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, created_at) VALUES ('a1', 'p1', 'Sam', 'Sample', 1, 1, 1), ('a2', 'p2', 'Sam', 'Sample', 1, 1, 1), ('a3', 't1', 'Sam', 'Sample', 1, 1, 1)",
    `INSERT INTO judging_item (id, edition_id, rubric, section, label, created_at) VALUES ('item', '${ED}', 'poster', 'content', 'Clarity', 1), ('talk', '${ED}', 'oral', 'talk', 'Clarity', 1)`,
    `INSERT INTO award (id, slug, name, for_students, description, sort_order, created_at, updated_at) VALUES ('post', 'post', 'Postdoctoral Award', 1, '${poster("Postdoctoral Fellow")}', 0, 1, 1), ('ug-a', 'ug-a', 'First Undergraduate Award', 1, '${poster("Undergraduate Student")}', 1, 1, 1), ('ug-b', 'ug-b', 'Second Undergraduate Award', 1, '${poster("Undergraduate Student")}', 2, 1, 1), ('grad', 'grad', 'Graduate Award', 1, '${poster("Graduate Student")}', 3, 1, 1), ('open', 'open', 'Open Award', 0, NULL, 4, 1, 1)`,
  );
});

test("a group's award is chosen for the chair only when one award can be meant", async () => {
  const awards = ["post", "ug-a", "ug-b", "grad"].map((id) => ({
    id,
    ...fromDescription(
      poster(
        id === "post"
          ? "Postdoctoral Fellow"
          : id === "grad"
            ? "Graduate Student"
            : "Undergraduate Student",
      ),
    ),
  }));
  const row = (level: "undergraduate" | "graduate", format: "poster" | null, category: string) => ({
    level,
    format,
    category,
    totals: [3],
  });
  const groups = resultGroups(
    [
      row("undergraduate", "poster", "Virology"),
      row("undergraduate", "poster", "Soil"),
      row("graduate", "poster", "Virology"),
      row("undergraduate", null, "Virology"),
    ],
    awards,
  ).filter((g) => g.entries.length > 0);
  assert.deepEqual(
    groups.map((g) => [g.level, g.format, g.topic, g.awardId]),
    [
      ["undergraduate", "poster", "Soil", null],
      ["undergraduate", "poster", "Virology", null],
      ["undergraduate", null, null, null],
      ["graduate", "poster", "Virology", "grad"],
    ],
  );
  // The list a chair picks from holds only what fits the entry; an award that names no level or format fits any.
  const entry = { level: "undergraduate", format: "poster" } as const;
  const { awards: offered } = await da.awardRecords.forResults(chair, ED, []);
  assert.deepEqual(
    offered.filter((a) => awardFits(a, entry)).map((a) => a.id),
    ["ug-a", "ug-b", "open"],
  );
  assert.equal(awardFits(offered[1], { level: "undergraduate", format: null }), false);
});

test("an award for one topic is not chosen for an entry in another", () => {
  const award = { id: "medical", level: "graduate", format: "oral" } as const;
  const chosen = (category: string) =>
    resultGroups(
      [{ level: "graduate", format: "oral", category, totals: [3] }],
      [{ ...award, categoryLine: "Medical Microbiology" }],
    ).find((g) => g.entries.length > 0)?.awardId;
  assert.equal(chosen("Environmental Microbiology"), null);
  assert.equal(chosen("Medical Microbiology: Viruses"), "medical");
});

test("an award is recorded only under one for the entry's level and format", async () => {
  await scored("p1");
  await close();
  const win = { editionId: ED, abstractId: "p1", placement: "1st" };
  for (const awardId of ["post", "grad"]) {
    await assert.rejects(
      da.awardRecords.recordFromJudging(chair, { ...win, awardId }),
      /another level or format/,
    );
  }
  await assert.rejects(da.awardRecords.recordFromJudging(chair, { ...win, awardId: "" }), /Choose/);
  await da.awardRecords.recordFromJudging(chair, { ...win, awardId: "ug-b" });
});

test("a presenter's second winning entry under one award is its own record, and the first is not entered twice", async () => {
  await scored("p1");
  await scored("p2");
  await close();
  const win = { editionId: ED, awardId: "ug-a", placement: "1st" };
  await da.awardRecords.recordFromJudging(chair, { ...win, abstractId: "p1" });
  await da.awardRecords.recordFromJudging(chair, { ...win, abstractId: "p2" });
  await assert.rejects(
    da.awardRecords.recordFromJudging(chair, { ...win, abstractId: "p1" }),
    AlreadyExistsError,
  );
  const rows = await d1
    .prepare("SELECT abstract_id AS id, category FROM award_recipient ORDER BY abstract_id")
    .all();
  assert.deepEqual(rows.results, [
    { id: "p1", category: "Virology" },
    { id: "p2", category: "Environmental Microbiology" },
  ]);
});

test("a chair files a recipient under the meeting's own year, and only for a meeting on file", async () => {
  const typed = { awardId: "open", personName: "Kit Typed", editionId: ED };
  await assert.rejects(da.awardRecipients.create(chair, { ...typed, year: "2019" }), /2027/);
  const made = await da.awardRecipients.create(chair, { ...typed, year: "2027" });
  await assert.rejects(da.awardRecipients.update(chair, made.id, { year: "2019" }), /2027/);
  await assert.rejects(
    da.awardRecipients.create(admin, { ...typed, editionId: "no-such", year: "2027" }),
    ValidationError,
  );
  await assert.rejects(
    da.awardRecipients.update(admin, made.id, { editionId: "no-such" }),
    ValidationError,
  );
  // An admin files an older record as it was printed.
  await da.awardRecipients.update(admin, made.id, { year: "2026-27" });
});

test("a sheet sent as judging closes is not saved", async () => {
  await run(
    `INSERT INTO judge_assignment (id, edition_id, abstract_id, judge_id, created_at, updated_at) VALUES ('ja', '${ED}', 'p1', 'j1', 1, 1)`,
  );
  let closed = false;
  const batch = async (statements: D1PreparedStatement[]) => {
    if (!closed) {
      closed = true;
      await close();
    }
    return d1.batch(statements as never);
  };
  const racing = getDataAccess({
    DB: { prepare: (sql: string) => d1.prepare(sql), batch },
  } as unknown as Env);
  const sheet = { assignmentId: "ja", scores: { item: 3 } };
  await assert.rejects(racing.judgeScores.save(judge, sheet), DeadlinePassedError);
  const kept = await d1.prepare("SELECT count(*) AS n FROM judging_score").first<{ n: number }>();
  assert.equal(kept?.n, 0);
  const row = await d1.prepare("SELECT submitted_at AS at FROM judge_assignment").first();
  assert.deepEqual(row, { at: null });
  // Open again, the same sheet saves.
  await da.judging.setClosed(chair, ED, false);
  await da.judgeScores.save(judge, sheet);
});

test("a reviewer named an author afterwards no longer reads the other reviews", async () => {
  await run(
    `INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g2', 'r1', 'reviewer', '${ED}', 'active', 1), ('g3', 'r2', 'reviewer', '${ED}', 'active', 1)`,
    `INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('s1', '${ED}', 'u-author', 'S1', 'under_review', 1, 1)`,
    `INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('ra1', '${ED}', 's1', 'r1', 1, 1), ('ra2', '${ED}', 's1', 'r2', 1, 1)`,
  );
  const [r1, r2] = [as("r1", "reviewer"), as("r2", "reviewer")];
  for (const [who, assignmentId] of [
    [r1, "ra1"],
    [r2, "ra2"],
  ] as const) {
    await da.reviews.submit(who, { assignmentId, recommendation: "accept", scores: [] });
  }
  const others = async () => (await da.reviews.getAssignmentForReview(r1, "ra1")).otherReviews;
  assert.equal((await others()).length, 1);
  await run(
    "INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, is_presenting, created_at) VALUES ('a9', 's1', 'Reviewer', 'One', 'r1@example.com', 2, 0, 1)",
  );
  assert.deepEqual(await others(), []);
});

test("a review does not change once the abstract's decision is released", async () => {
  await run(
    `INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g2', 'r1', 'reviewer', '${ED}', 'active', 1)`,
    `INSERT INTO abstract (id, edition_id, submitter_id, title, status, level, created_at, updated_at) VALUES ('s1', '${ED}', 'u-author', 'S1', 'under_review', 'faculty', 1, 1)`,
    `INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('ra1', '${ED}', 's1', 'r1', 1, 1)`,
  );
  const review = { assignmentId: "ra1", recommendation: "accept" as const, scores: [] };
  await da.reviews.submit(as("r1", "reviewer"), review);
  await da.decisions.setDecision(chair, {
    abstractId: "s1",
    outcome: "accept",
    presentationType: "oral",
  });
  await da.reviews.submit(as("r1", "reviewer"), { ...review, recommendation: "revise" });
  await da.decisions.releaseDecisions(chair, ED, async () => ({ sent: true }));
  await assert.rejects(
    da.reviews.submit(as("r1", "reviewer"), { ...review, recommendation: "reject" }),
    DeadlinePassedError,
  );
});

test("once the meeting is over, a chair withdraws an abstract and its author does not", async () => {
  await run(`UPDATE edition SET status = 'complete' WHERE id = '${ED}'`);
  await assert.rejects(da.abstracts.withdraw(author, "t1"), /meeting is over/);
  assert.equal((await da.abstracts.withdraw(chair, "t1")).status, "withdrawn");
});

test("a talk's own time is inside its session", async () => {
  const day = Date.UTC(2027, 3, 2);
  const at = (hour: number) => day + (hour + 5) * 3_600_000;
  await run(
    `INSERT INTO program_session (id, edition_id, title, session_date, starts_at, ends_at, sort_order, created_at, updated_at) VALUES ('s', '${ED}', 'Talks', ${day}, ${at(9)}, ${at(10)}, 0, 1, 1)`,
    "INSERT INTO program_item (id, session_id, abstract_id, kind, sort_order, created_at, updated_at) VALUES ('i', 's', 't1', 'talk', 0, 1, 1)",
  );
  for (const time of ["08:59", "10:00", "15:00"]) {
    await assert.rejects(da.programItems.update(chair, "i", { time }), /outside the session/);
  }
  const saved = await da.programItems.update(chair, "i", { time: "09:45" });
  assert.equal(saved?.startsAt?.getTime(), at(9) + 45 * 60_000);
  // And stays inside it: new session hours that would leave the talk outside are refused.
  await assert.rejects(
    da.programSessions.update(chair, "s", { endsAt: new Date(at(9) + 30 * 60_000) }),
    /timed outside those hours/,
  );
  await da.programSessions.update(chair, "s", { endsAt: new Date(at(11)) });
});

test("a book and the codes on its abstracts are published together, or not at all", async () => {
  await da.books.generate(chair, ED);
  const fail = new Error("D1 is down");
  const failing = getDataAccess({
    DB: {
      prepare: (sql: string) => d1.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        // The batch that marks the book published also carries the codes: with one statement it would be the old way.
        if (statements.length > 1 && /abstract_book/.test(JSON.stringify(statements))) throw fail;
        return d1.batch(statements as never);
      },
    },
  } as unknown as Env);
  const status = async () =>
    (await d1.prepare("SELECT status FROM abstract_book").first<{ status: string }>())?.status;
  const codes = async () =>
    (await d1.prepare("SELECT count(*) AS n FROM abstract WHERE code IS NOT NULL").first<{
      n: number;
    }>())!.n;
  await failing.books.publish(chair, ED).catch(() => undefined);
  assert.deepEqual([await status(), await codes()], ["draft", 0]);
  await da.books.publish(chair, ED);
  assert.deepEqual([await status(), await codes()], ["published", 3]);
  await da.books.reopen(chair, ED);
  assert.deepEqual([await status(), await codes()], ["draft", 0]);
});
