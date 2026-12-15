import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  ConflictOfInterestError,
  DeadlinePassedError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import { meanOf, rankEntries, sameInstitution } from "../app/lib/data-access/judging-model";
import { institutionKey } from "../app/lib/data-access/people-names";
import { openTestData } from "./d1";

// Student award judging (migration 0051): the chair sets a rubric and assigns judges, a judge scores only their own
// entries and never across a conflict, and only the chair sees the ranking.
let mf: Miniflare;
let d1: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const ED = "ed-a";
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: ED }] } as Actor;
const otherChair: Actor = {
  userId: "u-chair",
  grants: [{ role: "chair", editionId: "ed-b" }],
} as Actor;
const student: Actor = { userId: "u-student", grants: [] } as Actor;
const judge = (n: number): Actor =>
  ({ userId: `j${n}`, grants: [{ role: "judge", editionId: ED }] }) as Actor;

const sheetId = async (judgeId: string, abstractId: string) =>
  (
    await d1
      .prepare("SELECT id FROM judge_assignment WHERE judge_id = ? AND abstract_id = ?")
      .bind(judgeId, abstractId)
      .first<{ id: string }>()
  )?.id ?? "";

async function scoreAll(who: Actor, abstractId: string, score: number, comment?: string) {
  const assignmentId = await sheetId(who.userId, abstractId);
  const criteria = await da.judging.criteria(who, ED);
  await da.judgeScores.save(who, {
    assignmentId,
    scores: Object.fromEntries(criteria.map((c) => [c.id, score])),
    comment,
  });
  return assignmentId;
}

before(async () => {
  ({ mf, da } = await openTestData());
  d1 = await mf.getD1Database("DB");
  const abstractRow = (id: string, level: string, format: string, entered: number, mentor = "") =>
    `('${id}', '${ED}', 'u-student', 'Entry ${id}', '${level}', '${format}', 'accepted', ${entered}, ${mentor ? `'${mentor}'` : "NULL"}, 1, 1)`;
  await d1.batch([
    d1.prepare(
      "INSERT INTO user (id, email, name, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 'Admin', 1, 1), ('u-chair', 'chair@example.com', 'Chair', 1, 1), ('u-student', 'student@example.com', 'Student', 1, 1), ('j1', 'J1@example.com', 'Judge One', 1, 1), ('j2', 'j2@example.com', 'Judge Two', 1, 1), ('j3', 'j3@example.com', 'Judge Three', 1, 1), ('j4', 'j4@example.com', 'Judge Four', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-a', 'spring-2027', 'Sample meeting', 'spring', 2027, 'scheduled', 1, 1), ('ed-b', 'fall-2027', 'Other meeting', 'fall', 2027, 'scheduled', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g1', 'j1', 'judge', 'ed-a', 'active', 1), ('g2', 'j2', 'judge', 'ed-a', 'active', 1), ('g3', 'j3', 'judge', 'ed-a', 'active', 1), ('g4', 'j4', 'judge', 'ed-a', 'active', 1)",
    ),
    // e1: j1 is the mentor. e2: the presenter is at j2's institution. e3: j3 is a co-author. e4: no conflicts.
    d1.prepare(
      `INSERT INTO abstract (id, edition_id, submitter_id, title, level, format, status, in_competition, mentor_email, created_at, updated_at) VALUES ${[
        abstractRow("e1", "undergraduate", "oral", 1, "j1@example.com"),
        abstractRow("e2", "graduate", "poster", 1),
        abstractRow("e3", "undergraduate", "oral", 1),
        abstractRow("e4", "undergraduate", "oral", 1),
        abstractRow("out", "undergraduate", "oral", 0),
        abstractRow("fac", "faculty", "oral", 0),
      ].join(", ")}`,
    ),
    d1.prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, is_presenting, created_at) VALUES ('au-2', 'e2', 'Pat', 'Presenter', NULL, 1, 1, 1), ('au-3', 'e3', 'Sam', 'Student', NULL, 1, 1, 1), ('au-3b', 'e3', 'Jo', 'Coauthor', 'J3@Example.com', 2, 0, 1)",
    ),
    d1.prepare(
      "INSERT INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('af-2', 'e2', 1, 'Texas State University'), ('af-2b', 'e2', 2, 'Baylor University')",
    ),
    d1.prepare(
      "INSERT INTO author_affiliation (author_id, affiliation_id) VALUES ('au-2', 'af-2')",
    ),
  ]);
  await da.judging.setJudgeInstitution(chair, {
    editionId: ED,
    userId: "j2",
    institution: "texas state",
  });
});

after(async () => {
  await mf.dispose();
});

test("only a chair of the meeting or an admin runs judging and sees results", async () => {
  for (const who of [judge(1), student, otherChair]) {
    await assert.rejects(da.judging.board(who, ED), ForbiddenError);
    await assert.rejects(da.judging.loadDefaultRubric(who, ED), ForbiddenError);
    await assert.rejects(
      da.judging.addCriterion(who, ED, { section: "content", label: "Extra" }),
      ForbiddenError,
    );
    await assert.rejects(
      da.judging.assign(who, { editionId: ED, abstractId: "e4", judgeId: "j4" }),
      ForbiddenError,
    );
    await assert.rejects(da.judging.autoAssign(who, ED), ForbiddenError);
    await assert.rejects(da.judging.setClosed(who, ED, true), ForbiddenError);
    await assert.rejects(da.judgeScores.results(who, ED), ForbiddenError);
  }
  assert.equal((await da.judging.board(admin, ED)).entries.length, 4);
  assert.equal((await da.judgeScores.results(chair, ED)).groups.length, 4);
  // Someone with no part in the meeting cannot read its rubric either.
  await assert.rejects(da.judging.criteria(student, ED), ForbiddenError);
});

test("the default rubric loads once, in two groups, and the chair can edit it", async () => {
  await da.judging.loadDefaultRubric(chair, ED);
  const criteria = await da.judging.criteria(judge(1), ED);
  assert.equal(criteria.length, 5);
  assert.deepEqual(
    criteria.map((c) => c.section),
    ["content", "content", "content", "presentation", "presentation"],
  );
  await assert.rejects(da.judging.loadDefaultRubric(chair, ED), ValidationError);
  await assert.rejects(
    da.judging.addCriterion(chair, ED, { section: "style", label: "Extra" }),
    ValidationError,
  );
  await da.judging.addCriterion(chair, ED, { section: "content", label: "Extra" });
  const extra = (await da.judging.criteria(chair, ED)).find((c) => c.label === "Extra")!;
  await da.judging.updateCriterion(chair, extra.id, { section: "content", label: "Renamed" });
  await assert.rejects(da.judging.removeCriterion(judge(1), extra.id), ForbiddenError);
  await da.judging.removeCriterion(chair, extra.id);
  assert.equal((await da.judging.criteria(chair, ED)).length, 5);
});

test("a judge is never assigned their own student, institution or abstract", async () => {
  const refuse = (abstractId: string, judgeId: string) =>
    assert.rejects(
      da.judging.assign(chair, { editionId: ED, abstractId, judgeId }),
      ConflictOfInterestError,
    );
  await refuse("e1", "j1"); // mentor, the email compared without case
  await refuse("e2", "j2"); // "texas state" is Texas State University
  await refuse("e3", "j3"); // co-author by email
  // Only competition entries can be judged, and only by the meeting's judges.
  for (const abstractId of ["out", "fac"]) {
    await assert.rejects(
      da.judging.assign(chair, { editionId: ED, abstractId, judgeId: "j4" }),
      NotFoundError,
    );
  }
  await assert.rejects(
    da.judging.assign(chair, { editionId: ED, abstractId: "e4", judgeId: "u-student" }),
    ValidationError,
  );
  const board = await da.judging.board(chair, ED);
  const free = (id: string) =>
    board.entries
      .find((e) => e.id === id)!
      .free.map((j) => j.userId)
      .sort();
  assert.deepEqual(free("e1"), ["j2", "j3", "j4"]);
  assert.deepEqual(free("e2"), ["j1", "j3", "j4"]);
  assert.deepEqual(free("e3"), ["j1", "j2", "j4"]);
});

test("assigning automatically gives each entry three judges, evenly, around every conflict", async () => {
  await da.judging.assign(chair, { editionId: ED, abstractId: "e4", judgeId: "j1" });
  assert.deepEqual(await da.judging.autoAssign(chair, ED), { assigned: 11, short: 0 });
  const board = await da.judging.board(chair, ED);
  for (const entry of board.entries) assert.equal(entry.judges.length, 3, entry.id);
  assert.deepEqual(
    board.judges.map((j) => j.assigned),
    [3, 3, 3, 3],
  );
  const pairs = board.entries.flatMap((e) => e.judges.map((j) => `${e.id} ${j.judgeId}`));
  for (const blocked of ["e1 j1", "e2 j2", "e3 j3"]) assert.ok(!pairs.includes(blocked), blocked);
  // A second run has nothing left to do; asking for more than there are free judges reports the shortfall.
  assert.deepEqual(await da.judging.autoAssign(chair, ED), { assigned: 0, short: 0 });
  assert.deepEqual(await da.judging.autoAssign(chair, ED, 4), { assigned: 1, short: 3 });
  await da.judging.unassign(chair, await sheetId("j4", "e4"));
  await assert.rejects(da.judging.autoAssign(chair, ED, 0), ValidationError);
});

test("a judge sees and scores only their own assignments", async () => {
  const [meeting] = await da.judgeScores.listMine(judge(2));
  assert.deepEqual(meeting.entries.map((e) => e.title).sort(), [
    "Entry e1",
    "Entry e3",
    "Entry e4",
  ]);
  const theirs = await sheetId("j3", "e1");
  await assert.rejects(da.judgeScores.scoreSheet(judge(2), theirs), ForbiddenError);
  await assert.rejects(
    da.judgeScores.save(judge(2), { assignmentId: theirs, scores: {} }),
    ForbiddenError,
  );
  await assert.rejects(
    da.judgeScores.declareConflict(judge(2), { assignmentId: theirs }),
    ForbiddenError,
  );
  // The chair assigns but does not score, and a judge whose grant was removed is shut out.
  const own = await sheetId("j2", "e1");
  await assert.rejects(da.judgeScores.scoreSheet(chair, own), ForbiddenError);
  const revoked: Actor = { userId: "j2", grants: [] } as Actor;
  await assert.rejects(da.judgeScores.scoreSheet(revoked, own), ForbiddenError);
  assert.deepEqual(await da.judgeScores.listMine(revoked), []);
  const sheet = await da.judgeScores.scoreSheet(judge(2), own);
  assert.equal(sheet.criteria.length, 5);
  assert.equal(sheet.total, 3);
});

test("a score sheet needs every item from 1 to 5, and can change until judging closes", async () => {
  const assignmentId = await sheetId("j2", "e1");
  const criteria = await da.judging.criteria(judge(2), ED);
  const all = (score: number) => Object.fromEntries(criteria.map((c) => [c.id, score]));
  const save = (scores: Record<string, number>) =>
    da.judgeScores.save(judge(2), { assignmentId, scores });
  await assert.rejects(save({ [criteria[0].id]: 4 }), ValidationError);
  await assert.rejects(save(all(6)), ValidationError);
  await assert.rejects(save(all(2.5)), ValidationError);
  await save(all(3));
  await save(all(5));
  assert.equal((await da.judgeScores.scoreSheet(judge(2), assignmentId)).scores[criteria[0].id], 5);
  // Once scoring has started the rubric keeps its items.
  await assert.rejects(da.judging.removeCriterion(chair, criteria[0].id), ValidationError);

  await da.judging.setClosed(chair, ED, true);
  await assert.rejects(save(all(1)), DeadlinePassedError);
  await assert.rejects(
    da.judgeScores.declareConflict(judge(2), { assignmentId }),
    DeadlinePassedError,
  );
  await assert.rejects(da.judging.autoAssign(chair, ED), DeadlinePassedError);
  assert.equal((await da.judgeScores.scoreSheet(judge(2), assignmentId)).closed, true);
  await da.judging.setClosed(chair, ED, false);
  await save(all(5));
});

test("a conflict that appears after assignment still blocks scoring, and a declared one removes the assignment", async () => {
  await d1.prepare("UPDATE abstract SET mentor_email = 'j4@example.com' WHERE id = 'e3'").run();
  await assert.rejects(scoreAll(judge(4), "e3", 4), ConflictOfInterestError);
  await d1.prepare("UPDATE abstract SET mentor_email = NULL WHERE id = 'e3'").run();

  const assignmentId = await sheetId("j1", "e2");
  await da.judgeScores.declareConflict(judge(1), { assignmentId, note: "Former student" });
  assert.equal(await sheetId("j1", "e2"), "");
  await assert.rejects(
    da.judging.assign(chair, { editionId: ED, abstractId: "e2", judgeId: "j1" }),
    ConflictOfInterestError,
  );
  assert.deepEqual(await da.judging.autoAssign(chair, ED), { assigned: 0, short: 1 });
  const e2 = (await da.judging.board(chair, ED)).entries.find((e) => e.id === "e2")!;
  assert.deepEqual(e2.steppedAside, [{ name: "Judge One", note: "Former student" }]);
});

test("results rank each group by the mean of the judges' totals and flag thin ones", async () => {
  assert.equal(meanOf([]), null);
  assert.equal(meanOf([25, 20, 16]), 20.33);
  assert.deepEqual(
    rankEntries([
      { id: "a", totals: [10, 20] },
      { id: "b", totals: [] },
      { id: "c", totals: [25] },
      { id: "d", totals: [15] },
    ]).map((e) => [e.id, e.mean, e.rank]),
    [
      ["c", 25, 1],
      ["a", 15, 2],
      ["d", 15, 2],
      ["b", null, null],
    ],
  );

  await scoreAll(judge(1), "e4", 5, "Clear and confident.");
  await scoreAll(judge(2), "e4", 4);
  await scoreAll(judge(3), "e4", 3);
  const { groups, maxTotal } = await da.judgeScores.results(chair, ED);
  assert.equal(maxTotal, 25);
  assert.deepEqual(
    groups.map((g) => `${g.level} ${g.format}`),
    ["undergraduate oral", "undergraduate poster", "graduate oral", "graduate poster"],
  );
  const oral = groups[0].entries;
  assert.deepEqual(
    oral.map((e) => [e.id, e.rank, e.mean, e.judges.length, e.short]),
    [
      ["e1", 1, 25, 1, true],
      ["e4", 2, 20, 3, false],
      ["e3", null, null, 0, true],
    ],
  );
  assert.deepEqual(oral[1].totals, [25, 20, 15]);
  assert.equal(oral[1].judges[0].comment, "Clear and confident.");
  assert.deepEqual(
    groups[3].entries.map((e) => e.id),
    ["e2"],
  );
});

test("only undergraduate and graduate abstracts enter the competition", async () => {
  const enter = (id: string, patch = {}) =>
    da.abstracts.update(chair, id, { inCompetition: true, ...patch });
  await assert.rejects(enter("fac"), ValidationError);
  await assert.rejects(enter("out", { level: "postdoctoral" }), ValidationError);
  assert.equal((await enter("out", { mentorEmail: " Mentor@Example.com " })).inCompetition, true);
  assert.equal((await da.abstracts.get(chair, "out")).mentorEmail, "mentor@example.com");
  await assert.rejects(
    da.abstracts.update(chair, "out", { mentorEmail: "nobody" }),
    ValidationError,
  );
  // Leaving the student levels takes the abstract out; high school may present but is not a student award level.
  assert.equal((await da.abstracts.update(chair, "out", { level: "staff" })).inCompetition, false);
  assert.equal(
    (await da.abstracts.update(chair, "out", { level: "high_school" })).inCompetition,
    false,
  );
});

test("a judge's institution conflicts with the same place however it is printed, and not with a different one", () => {
  const same = (a: string, b: string) => sameInstitution(institutionKey(a), institutionKey(b));
  assert.ok(same("Texas State", "Texas State University"));
  assert.ok(same("Department of Biology, Baylor University", "Baylor University"));
  assert.ok(same("UNT", "University of North Texas"));
  assert.ok(same("Baylor", "Baylor University"));
  assert.ok(!same("University", "Texas State University"));
  assert.ok(!same("State University", "Texas State University"));
  assert.ok(!same("University of Texas at Austin", "Texas A&M University"));
  assert.ok(!same("University of Texas at Austin", "University of Texas at Dallas"));
  assert.ok(!same("Baylor College of Medicine", "Baylor University"));
});

test("a judge who has scored an entry cannot step away from it and lose the sheet", async () => {
  const scored = await d1
    .prepare(
      "SELECT a.id AS id, a.judge_id AS judge_id FROM judge_assignment a JOIN judge_score s ON s.assignment_id = a.id LIMIT 1",
    )
    .first<{ id: string; judge_id: string }>();
  assert.ok(scored, "an earlier case left a scored sheet");
  const who = { userId: scored.judge_id, grants: [{ role: "judge", editionId: ED }] } as Actor;
  await assert.rejects(
    da.judgeScores.declareConflict(who, { assignmentId: scored.id }),
    ValidationError,
  );
  const kept = await d1
    .prepare("SELECT COUNT(*) AS n FROM judge_score WHERE assignment_id = ?")
    .bind(scored.id)
    .first<{ n: number }>();
  assert.ok((kept?.n ?? 0) > 0);
});
