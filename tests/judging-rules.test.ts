import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resetDb } from "@dustinedwards/devkit/d1";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  ConflictOfInterestError,
  DeadlinePassedError,
  FieldErrors,
  ForbiddenError,
  ValidationError,
} from "../app/lib/data-access";
import { hiddenOwnNote } from "../app/lib/data-access/judging-model";
import { STANDARD_RUBRICS } from "../app/lib/rubrics";
import { openTestData } from "./d1";

// The judging rules the 2026-12-24 audit found broken or untested. Each case starts from the same small meeting: three
// undergraduate talks (e1 to e3), one graduate poster (p1), three judges and an empty rubric.
let mf: Miniflare;
let d1: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const ED = "ed-a";
const as = (userId: string, role?: string, editionId: string | null = ED) =>
  ({ userId, grants: role ? [{ role, editionId }] : [] }) as Actor;
const admin = as("u-admin", "admin", null);
const chair = as("u-chair", "chair");
const otherChair = as("u-chair", "chair", "ed-b");
const judge = (n: number) => as(`j${n}`, "judge");
const TALKS = ["e1", "e2", "e3"];

const run = (...statements: string[]) => d1.batch(statements.map((sql) => d1.prepare(sql)));
const count = async (from: string) =>
  (await d1.prepare(`SELECT count(*) AS n FROM ${from}`).first<{ n: number }>())!.n;
const seat = async (n: number, abstractId: string) => {
  await da.judging.assign(admin, { editionId: ED, abstractId, judgeId: `j${n}` });
  return (await d1
    .prepare("SELECT id FROM judge_assignment WHERE judge_id = ? AND abstract_id = ?")
    .bind(`j${n}`, abstractId)
    .first<{ id: string }>())!.id;
};
async function score(n: number, abstractId: string, value: number) {
  const assignmentId = await seat(n, abstractId);
  const { criteria } = await da.judgeScores.scoreSheet(judge(n), assignmentId);
  const scores = Object.fromEntries(criteria.map((c) => [c.id, value]));
  await da.judgeScores.save(judge(n), { assignmentId, scores });
  return assignmentId;
}
const boardEntry = async (id: string) =>
  (await da.judging.board(chair, ED)).entries.find((e) => e.id === id)!;
const talks = async (who: Actor) => (await da.judgeScores.results(who, ED)).groups[0].entries;
const itemInput = (c: {
  rubric: string;
  section: string;
  label: string;
  description: string | null;
  levels: string[] | null;
}) => ({
  group: `${c.rubric}:${c.section}`,
  label: c.label,
  description: c.description ?? "",
  levels: c.levels?.join("\r\n") ?? "",
});

before(async () => {
  ({ mf, da } = await openTestData());
  d1 = await mf.getD1Database("DB");
});
after(() => mf.dispose());

beforeEach(async () => {
  const entry = (id: string, level: string, format: string) =>
    `('${id}', '${ED}', 'u-student', 'Entry ${id}', '${level}', '${format}', 'accepted', 1, 1, 1)`;
  await resetDb(d1);
  await run(
    "INSERT INTO user (id, email, name, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 'Admin', 1, 1), ('u-chair', 'chair@example.com', 'Chair', 1, 1), ('u-student', 'student@example.com', 'Student', 1, 1), ('j1', 'j1@example.com', 'Judge One', 1, 1), ('j2', 'j2@example.com', 'Judge Two', 1, 1), ('j3', 'j3@example.com', 'Judge Three', 1, 1)",
    "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-a', 'spring-2027', 'Sample meeting', 'spring', 2027, 'scheduled', 1, 1), ('ed-b', 'fall-2027', 'Other meeting', 'fall', 2027, 'scheduled', 1, 1)",
    "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g1', 'j1', 'judge', 'ed-a', 'active', 1), ('g2', 'j2', 'judge', 'ed-a', 'active', 1), ('g3', 'j3', 'judge', 'ed-a', 'active', 1)",
    `INSERT INTO abstract (id, edition_id, submitter_id, title, level, format, status, in_competition, created_at, updated_at) VALUES ${[
      ...TALKS.map((id) => entry(id, "undergraduate", "oral")),
      entry("p1", "graduate", "poster"),
    ].join(", ")}`,
  );
  await da.judging.loadDefaultRubric(chair, ED);
});

test("a chair's own entry keeps its place in the ranking and is counted, not shown", async () => {
  await run("UPDATE abstract SET mentor_email = 'chair@example.com' WHERE id IN ('e1', 'p1')");
  for (const [id, value] of [
    ["e1", 6],
    ["e2", 5],
    ["e3", 4],
  ] as const)
    await score(1, id, value);
  assert.deepEqual(
    (await talks(admin)).map((e) => [e.id, e.rank]),
    [
      ["e1", 1],
      ["e2", 2],
      ["e3", 3],
    ],
  );
  assert.deepEqual(
    (await talks(chair)).map((e) => [e.id, e.rank]),
    [
      ["e2", 2],
      ["e3", 3],
    ],
  );
  const mine = await da.judgeScores.results(chair, ED);
  assert.equal(mine.hiddenOwn, 2);
  assert.ok(!JSON.stringify(mine).includes('"e1"'));
  assert.equal((await da.judgeScores.results(admin, ED)).hiddenOwn, 0);
  assert.match(hiddenOwnNote(1), /^1 presentation of yours or your students is not shown/);
});

test("a topic that holds only the chair's own entry is not listed as an empty group", async () => {
  await run(
    "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('cat', 'ed-a', 'Medical Microbiology', 1)",
    "INSERT INTO award (id, slug, name, for_students, description, sort_order, created_at, updated_at) VALUES ('aw', 'med-rules', 'Sample Medical Award', 1, 'Recognizes outstanding Oral Presentation of Undergraduate Student research in Medical Microbiology.', 1, 1, 1)",
    "UPDATE abstract SET category_id = 'cat', mentor_email = 'chair@example.com' WHERE id = 'e1'",
  );
  const topics = async (who: Actor) =>
    (await da.judgeScores.results(who, ED)).groups
      .filter((g) => g.level === "undergraduate" && g.format === "oral")
      .map((g) => g.topic);
  assert.deepEqual(await topics(admin), ["Medical Microbiology", "Other Topics"]);
  assert.deepEqual(await topics(chair), ["Other Topics"]);
});

test("posters are ranked within their own topic, and a winner keeps it on the page and the certificate", async () => {
  await run(
    "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('virus', 'ed-a', 'Virology', 1), ('soil', 'ed-a', 'Environmental Microbiology', 1)",
    "INSERT INTO abstract (id, edition_id, submitter_id, title, level, format, category_id, status, in_competition, created_at, updated_at) VALUES ('p2', 'ed-a', 'u-student', 'P2', 'graduate', 'poster', 'virus', 'accepted', 1, 1, 1), ('p3', 'ed-a', 'u-student', 'P3', 'graduate', 'poster', 'soil', 'accepted', 1, 1, 1)",
    "INSERT INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, created_at) VALUES ('pa', 'p3', 'Sam', 'Sample', 1, 1, 1)",
    "UPDATE abstract SET category_id = 'virus' WHERE id = 'e1'",
    "INSERT INTO award (id, slug, name, for_students, description, created_at, updated_at) VALUES ('aw', 'poster', 'Poster Award', 1, 'Recognizes outstanding Poster Presentation of Graduate Student research.', 1, 1)",
  );
  await score(1, "p2", 5);
  await score(1, "p3", 3);
  const { groups } = await da.judgeScores.results(admin, ED);
  assert.deepEqual(
    groups
      .filter((g) => g.level === "graduate" && g.format === "poster")
      .map((g) => [g.topic, g.awardId, g.entries.map((e) => `${e.rank} ${e.id}`)]),
    [
      ["Environmental Microbiology", "aw", ["1 p3"]],
      ["Virology", "aw", ["1 p2"]],
      ["Other Topics", "aw", ["null p1"]],
    ],
  );
  // Talks of several topics are still one list where no award takes a topic.
  assert.equal((await talks(admin)).length, 3);
  const win = { editionId: ED, abstractId: "p3", awardId: "aw", placement: "1st" };
  await da.judging.setClosed(chair, ED, true);
  await da.awardRecords.recordFromJudging(admin, win);
  const [certificate] = (await da.certificates.list(admin, ED)).awards;
  assert.equal(certificate?.award?.categoryLine, "Environmental Microbiology");
  const { years } = await da.awards.getBySlug("poster");
  assert.equal(years[0]?.categories[0]?.category, "Environmental Microbiology");
});

test("two people recording the same winner at once leave one row", async () => {
  await run(
    "INSERT INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, created_at) VALUES ('ea', 'e1', 'Sam', 'Sample', 1, 1, 1)",
    "INSERT INTO award (id, slug, name, created_at, updated_at) VALUES ('aw', 'talk', 'Talk Award', 1, 1)",
  );
  const win = { editionId: ED, abstractId: "e1", awardId: "aw", placement: "1st" };
  await score(1, "e1", 5);
  await da.judging.setClosed(chair, ED, true);
  const tries = await Promise.allSettled(
    Array.from({ length: 6 }, () => da.awardRecords.recordFromJudging(admin, win)),
  );
  assert.equal(tries.filter((t) => t.status === "fulfilled").length, 1);
  assert.equal(await count("award_recipient WHERE abstract_id = 'e1'"), 1);
});

test("a judge whose address is on a merged record is at the school of either record", async () => {
  await run(
    "INSERT INTO person (id, display_name, institution, merged_into_id, created_at, updated_at) VALUES ('kept', 'Judge One', 'Kept University', NULL, 1, 1), ('gone', 'J One', 'Former College', 'kept', 1, 1)",
    "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES ('pe', 'gone', 'j1@example.com', 'record', 0, 1)",
    "INSERT INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('a1', 'e1', 1, 'Kept University'), ('a2', 'e2', 1, 'Former College'), ('a3', 'e3', 1, 'Third Institute')",
    "INSERT INTO author (id, abstract_id, first_name, last_name, ordinal, created_at) VALUES ('w1', 'e1', 'A', 'B', 1, 1), ('w2', 'e2', 'C', 'D', 1, 1), ('w3', 'e3', 'E', 'F', 1, 1)",
  );
  for (const id of ["e1", "e2"]) await assert.rejects(seat(1, id), ConflictOfInterestError, id);
  await seat(1, "e3");
});

test("a judge is matched by every proven address, person record and recorded name", async () => {
  await run(
    // p-old was merged into p-mid, and p-mid into p-one: all three are the judge.
    "INSERT INTO person (id, display_name, merged_into_id, created_at, updated_at) VALUES ('p-one', 'Judge One', NULL, 1, 1), ('p-mid', 'J One', 'p-one', 1, 1), ('p-old', 'J. One', 'p-mid', 1, 1)",
    "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES ('pe1', 'p-one', 'j1@example.com', 'record', 0, 1), ('pe2', 'p-old', 'j1.home@example.org', 'record', 0, 1), ('pe3', 'p-one', 'j1.claim@example.org', 'imported', 0, 1)",
    "INSERT INTO person_name (id, person_id, name, normalized, created_at) VALUES ('pn1', 'p-old', 'Una Uno', 'una uno', 1)",
    "UPDATE abstract SET mentor_email = 'J1.Home@example.org' WHERE id = 'e1'",
    "INSERT INTO author (id, abstract_id, first_name, last_name, email, person_id, ordinal, created_at) VALUES ('au2', 'e2', 'X', 'Y', NULL, 'p-mid', 1, 1), ('au3', 'e3', 'Una', 'Uno', NULL, NULL, 1, 1)",
    // An address nobody proved is only a claim.
    "UPDATE abstract SET mentor_email = 'j1.claim@example.org' WHERE id = 'p1'",
  );
  for (const [id, words] of [
    ["e1", /mentor/],
    ["e2", /author/],
    ["e3", /author/],
  ] as const) {
    await assert.rejects(
      seat(1, id),
      (error) => error instanceof ConflictOfInterestError && words.test(error.message),
      id,
    );
    assert.ok(!(await boardEntry(id)).free.some((j) => j.userId === "j1"), id);
  }
  await seat(1, "p1");
});

test("a conflict that appears after scoring is flagged on the board and in the results until the judge is removed", async () => {
  const assignmentId = await score(1, "e1", 6);
  await score(2, "e1", 3);
  const flags = async () => [
    (await boardEntry("e1")).judges.map((j) => j.conflict).sort(),
    (await talks(chair))[0].judges.map((j) => [j.name, j.conflict]),
  ];
  assert.deepEqual(await flags(), [
    [null, null],
    [
      ["Judge One", null],
      ["Judge Two", null],
    ],
  ]);
  await run("UPDATE abstract SET mentor_email = 'j1@example.com' WHERE id = 'e1'");
  assert.deepEqual(await flags(), [
    ["Mentor", null],
    [
      ["Judge One", "Mentor"],
      ["Judge Two", null],
    ],
  ]);
  // Flagged, not dropped: the score counts until a chair removes the judge.
  assert.equal((await talks(chair))[0].mean, 40.5);
  // Taking the judge's role away leaves the scores, so it leaves the flag.
  await run("DELETE FROM role_grant WHERE user_id = 'j1'");
  assert.ok((await boardEntry("e1")).judges.some((j) => j.conflict === "Mentor"));
  assert.equal((await talks(chair))[0].judges[0].conflict, "Mentor");
  await da.judging.unassign(chair, assignmentId);
  assert.equal((await talks(chair))[0].mean, 27);
});

test("the standard rubrics load once when two chairs load them together, and only into an empty rubric", async () => {
  await run("DELETE FROM judging_item");
  const loads = await Promise.allSettled([
    da.judging.loadDefaultRubric(chair, ED),
    da.judging.loadDefaultRubric(admin, ED),
  ]);
  assert.deepEqual(loads.map((l) => l.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(await count("judging_item"), 19);

  await run("DELETE FROM judging_item WHERE rubric = 'poster'");
  await da.judging.addCriterion(chair, ED, { group: "poster:content", label: "Our own" });
  await run("DELETE FROM judging_item WHERE rubric = 'oral'");
  await da.judging.loadDefaultRubric(chair, ED);
  const items = await da.judging.criteria(chair, ED);
  assert.deepEqual(
    items.filter((c) => c.rubric === "poster").map((c) => c.label),
    ["Our own"],
  );
  assert.equal(items.filter((c) => c.rubric === "oral").length, 9);
});

test("the loaded rubrics are the branch's score sheets word for word", async () => {
  const items = await da.judging.criteria(chair, ED);
  for (const rubric of ["poster", "oral"] as const) {
    assert.deepEqual(
      items
        .filter((c) => c.rubric === rubric)
        .map(({ section, label, description, levels }) => ({
          section,
          label,
          description,
          levels,
        })),
      STANDARD_RUBRICS[rubric],
    );
  }
  // The wording was checked against the paper sheets on 2026-12-24. A change to it is a decision: update this with it.
  assert.equal(
    createHash("sha256").update(JSON.stringify(STANDARD_RUBRICS)).digest("hex"),
    "d2c0dee6904b04be42e31948258640f13d2448c36cdd8ae0841f4040757d8a71",
  );
});

test("an entry that left the competition is in no judge's count, reminder or seat", async () => {
  const [first] = [await seat(1, "e1"), await seat(1, "e2"), await seat(1, "e3")];
  const seen = async () => {
    const sheet = await da.judgeScores.scoreSheet(judge(1), first);
    const work = await da.reminders.openWork(chair, ED, "judge");
    const row = (await da.judging.board(chair, ED)).judges.find((j) => j.userId === "j1")!;
    return [sheet.total, work[0].open.length, row.assigned];
  };
  assert.deepEqual(await seen(), [3, 3, 3]);
  await run("UPDATE abstract SET in_competition = 0 WHERE id = 'e2'");
  assert.deepEqual(await seen(), [2, 2, 2]);
  await run("UPDATE abstract SET status = 'rejected' WHERE id = 'e3'");
  assert.deepEqual(await seen(), [1, 1, 1]);
});

test("a scored rubric keeps its items, names, scale and score descriptions; what judges look for can change", async () => {
  await score(1, "p1", 3);
  const items = await da.judging.criteria(chair, ED);
  const poster = items.find((c) => c.rubric === "poster")!;
  const oral = items.find((c) => c.rubric === "oral")!;
  const input = itemInput(poster);
  for (const change of [
    { label: "Renamed" },
    { levels: [...poster.levels!].reverse().join("\n") },
    { levels: "" },
    { group: "oral:talk", levels: "" },
  ]) {
    await assert.rejects(
      da.judging.updateCriterion(chair, poster.id, { ...input, ...change }),
      ValidationError,
      JSON.stringify(change),
    );
  }
  // Nor may an item move into it from the rubric nobody has used yet.
  await assert.rejects(
    da.judging.updateCriterion(chair, oral.id, { ...itemInput(oral), group: "poster:content" }),
    ValidationError,
  );
  await assert.rejects(
    da.judging.addCriterion(chair, ED, { group: "poster:content", label: "Extra" }),
    ValidationError,
  );
  await da.judging.updateCriterion(chair, poster.id, { ...input, description: "Clearer." });
  await da.judging.updateCriterion(chair, oral.id, { ...itemInput(oral), label: "Renamed" });
  assert.deepEqual(await da.judging.rubricLocks(chair, ED), { closed: false, scored: ["poster"] });
});

test("closed judging keeps the rubric, the assignments and the scores", async () => {
  const assignmentId = await score(1, "p1", 3);
  const oral = (await da.judging.criteria(chair, ED)).find((c) => c.rubric === "oral")!;
  await da.judging.setClosed(chair, ED, true);
  for (const change of [
    () => da.judging.updateCriterion(chair, oral.id, { ...itemInput(oral), description: "New" }),
    () => da.judging.addCriterion(chair, ED, { group: "oral:talk", label: "Extra" }),
    () => da.judging.removeCriterion(chair, oral.id),
    () => da.judging.loadDefaultRubric(chair, ED),
    () => da.judging.unassign(chair, assignmentId),
  ]) {
    await assert.rejects(change(), DeadlinePassedError, String(change));
  }
  assert.equal(await count("judging_score"), 10);
});

test("only a chair of the meeting removes a judge, edits an item or sets a judge's institution", async () => {
  const assignmentId = await seat(1, "e1");
  const [item] = await da.judging.criteria(chair, ED);
  for (const who of [otherChair, judge(1), as("u-student")]) {
    await assert.rejects(da.judging.unassign(who, assignmentId), ForbiddenError);
    await assert.rejects(da.judging.updateCriterion(who, item.id, itemInput(item)), ForbiddenError);
    await assert.rejects(da.judging.rubricLocks(who, ED), ForbiddenError);
    await assert.rejects(
      da.judging.setJudgeInstitution(who, { editionId: ED, userId: "j1", institution: "X" }),
      ForbiddenError,
    );
  }
  assert.equal(await count("judge_assignment"), 1);
});

test("a scored entry stays in its place in closed results, by every way out", async () => {
  await score(1, "e1", 5);
  await run(
    ...["e1", "e2"].map(
      (id) =>
        `INSERT INTO decision (id, edition_id, abstract_id, outcome, presentation_type, decided_by_id, decided_at, created_at, updated_at) VALUES ('d-${id}', 'ed-a', '${id}', 'accept', 'poster', 'u-admin', 1, 1, 1)`,
    ),
  );
  await run(
    "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('cat', 'ed-a', 'Virology', 1)",
  );
  await da.judging.setClosed(chair, ED, true);
  const send = async () => ({ sent: true as const });
  const stays = (error: unknown) =>
    error instanceof ValidationError && /Judging is closed/.test(error.message);
  for (const leave of [
    () => da.abstracts.update(chair, "e1", { inCompetition: false }),
    () => da.abstracts.update(chair, "e1", { level: "faculty" }),
    () => da.abstracts.update(chair, "e1", { format: "poster" }),
    () => da.abstracts.update(chair, "e1", { level: "graduate" }),
    () => da.abstracts.update(chair, "e1", { categoryId: "cat" }),
    () => da.abstracts.withdraw(chair, "e1"),
  ]) {
    await assert.rejects(leave(), stays, String(leave));
  }
  await run(
    "INSERT INTO decision_release (abstract_id, edition_id, released_by_id, released_at) VALUES ('e1', 'ed-a', 'u-admin', 1)",
  );
  await assert.rejects(da.decisions.clearDecision(chair, "e1"), stays);
  await run("DELETE FROM decision_release WHERE abstract_id = 'e1'");
  // The staged decisions make both talks posters: only the one nobody scored moves.
  const released = await da.decisions.releaseDecisions(chair, ED, send);
  assert.deepEqual([released.released, released.unreleased, released.failed], [1, 1, 0]);
  assert.match(released.firstError ?? "", /Judging is closed/);
  assert.equal((await talks(chair))[0].mean, 45);
  assert.equal((await talks(chair)).length, 2);

  // Anything else about it, and an entry with no scores, still changes; and all of it once judging is open.
  await da.abstracts.update(chair, "e1", { title: "New title", inCompetition: true });
  await da.abstracts.update(chair, "e3", { inCompetition: false });
  await da.judging.setClosed(chair, ED, false);
  assert.equal(
    (await da.abstracts.update(chair, "e1", { inCompetition: false })).inCompetition,
    false,
  );
});

test("seating judges automatically leaves the chair's own entries for someone else", async () => {
  await run("UPDATE abstract SET mentor_email = 'chair@example.com' WHERE id = 'e1'");
  await da.judging.autoAssign(chair, ED);
  const { results: seated } = await d1
    .prepare("SELECT DISTINCT abstract_id FROM judge_assignment")
    .all<{ abstract_id: string }>();
  assert.ok(!seated.some((row) => row.abstract_id === "e1"), "the chair seated judges on e1");
  assert.ok(seated.some((row) => row.abstract_id === "e2"));
  // An admin seats it.
  await da.judging.autoAssign(admin, ED);
  const mine = await d1
    .prepare("SELECT COUNT(*) AS n FROM judge_assignment WHERE abstract_id = 'e1'")
    .first<{ n: number }>();
  assert.ok((mine?.n ?? 0) > 0, "an admin could not seat judges on e1");
});

test("a former judge fills a seat only with a sheet they scored", async () => {
  await score(1, "e1", 5);
  await seat(2, "e1");
  await seat(3, "e1");
  await run("DELETE FROM abstract WHERE id IN ('e2', 'e3', 'p1')");
  const revoke = (id: string) => `UPDATE role_grant SET status = 'revoked' WHERE id = '${id}'`;
  await run(revoke("g1"));
  assert.deepEqual(await da.judging.autoAssign(chair, ED), { assigned: 0, short: 0 });
  await run(revoke("g2"));
  assert.equal((await boardEntry("e1")).seats, 2);
  assert.deepEqual(await da.judging.autoAssign(chair, ED), { assigned: 0, short: 1 });
  await run(
    "INSERT INTO user (id, email, name, created_at, updated_at) VALUES ('j4', 'j4@example.com', 'Judge Four', 1, 1)",
    "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g4', 'j4', 'judge', 'ed-a', 'active', 1)",
  );
  assert.deepEqual(await da.judging.autoAssign(chair, ED), { assigned: 1, short: 0 });
});

test("a score sheet lists its items section by section, an added one with its own", async () => {
  await da.judging.addCriterion(chair, ED, { group: "poster:content", label: "Extra" });
  const { criteria } = await da.judgeScores.scoreSheet(judge(1), await seat(1, "p1"));
  assert.deepEqual(
    criteria.map((c) => c.section),
    [...Array(6).fill("content"), ...Array(4).fill("delivery"), "impact"],
  );
  assert.equal(criteria[5].label, "Extra");
});

test("a sheet with no submitted date does not count", async () => {
  const assignmentId = await score(1, "e1", 5);
  await run(`UPDATE judge_assignment SET submitted_at = NULL WHERE id = '${assignmentId}'`);
  assert.equal((await da.judgeScores.scoreSheet(judge(1), assignmentId)).scored, false);
  const e1 = (await talks(chair)).find((e) => e.id === "e1")!;
  assert.deepEqual([e1.rank, e1.judges.length], [null, 0]);
});

test("a judge's entries are listed in the order of the day, and a sheet names every item left unscored", async () => {
  const [, pm, am] = [await seat(1, "e1"), await seat(1, "e2"), await seat(1, "e3")];
  await run(
    "INSERT INTO program_session (id, edition_id, title, starts_at, ends_at, created_at, updated_at) VALUES ('ps-pm', 'ed-a', 'Afternoon', 1900020000000, 1900023600000, 1, 1), ('ps-am', 'ed-a', 'Morning', 1900000000000, 1900003600000, 1, 1)",
    "INSERT INTO program_item (id, session_id, kind, abstract_id, created_at, updated_at) VALUES ('pi-2', 'ps-pm', 'talk', 'e2', 1, 1), ('pi-3', 'ps-am', 'talk', 'e3', 1, 1)",
  );
  // The morning talk, then the afternoon one, then the entry with no time yet.
  const [meeting] = await da.judgeScores.listMine(judge(1));
  assert.deepEqual(
    meeting.entries.map((e) => e.title),
    ["Entry e3", "Entry e2", "Entry e1"],
  );
  const sheet = await da.judgeScores.scoreSheet(judge(1), am);
  assert.equal(sheet.nextAssignmentId, pm);
  const { criteria } = sheet;
  await assert.rejects(
    da.judgeScores.save(judge(1), { assignmentId: am, scores: { [criteria[0].id]: 4 } }),
    (error: unknown) => {
      assert.ok(error instanceof FieldErrors);
      assert.deepEqual(
        error.fields.map((f) => f.id),
        criteria.slice(1).map((c) => `score-${c.id}`),
      );
      assert.match(error.fields[0].text, /^Choose a score from \d+ to \d+ for ".+"\.$/);
      return true;
    },
  );
});
