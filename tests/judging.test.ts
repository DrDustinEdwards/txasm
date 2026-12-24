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
import { postedScores } from "../app/lib/rubrics";
import { openTestData } from "./d1";

// Student award judging (migration 0051): the chair sets a rubric and assigns judges, a judge scores only their own
// entries and never across a conflict, and only the chair sees the ranking.
let mf: Miniflare;
let d1: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const ED = "ed-a";
const admin: Actor = {
  userId: "u-admin",
  grants: [{ role: "admin", editionId: null }],
} as Actor;
const chair: Actor = {
  userId: "u-chair",
  grants: [{ role: "chair", editionId: ED }],
} as Actor;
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

/** Every item of the entry's own rubric at one score. */
async function scoreAll(who: Actor, abstractId: string, score: number, comment?: string) {
  const assignmentId = await sheetId(who.userId, abstractId);
  const { criteria } = await da.judgeScores.scoreSheet(who, assignmentId);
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
      da.judging.addCriterion(who, ED, {
        group: "poster:content",
        label: "Extra",
      }),
      ForbiddenError,
    );
    await assert.rejects(
      da.judging.assign(who, {
        editionId: ED,
        abstractId: "e4",
        judgeId: "j4",
      }),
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

test("the standard rubrics load once, one for posters and one for talks, and the chair can edit them", async () => {
  await da.judging.loadDefaultRubric(chair, ED);
  const criteria = await da.judging.criteria(judge(1), ED);
  const of = (rubric: string) => criteria.filter((c) => c.rubric === rubric);
  assert.equal(of("poster").length, 10);
  assert.equal(of("oral").length, 9);
  assert.ok(of("poster").every((c) => c.levels?.length === 5));
  assert.ok(of("oral").every((c) => c.levels === null));
  assert.deepEqual(
    of("poster").map((c) => c.section),
    [...Array(5).fill("content"), ...Array(4).fill("delivery"), "impact"],
  );
  await assert.rejects(da.judging.loadDefaultRubric(chair, ED), ValidationError);
  for (const group of ["poster:talk", "oral:content", "style"]) {
    await assert.rejects(
      da.judging.addCriterion(chair, ED, { group, label: "Extra" }),
      ValidationError,
    );
  }
  // Descriptions cover every score of the scale or none.
  await assert.rejects(
    da.judging.addCriterion(chair, ED, {
      group: "poster:content",
      label: "Extra",
      levels: "One\nTwo",
    }),
    ValidationError,
  );
  await da.judging.addCriterion(chair, ED, {
    group: "poster:content",
    label: "Extra",
  });
  const extra = (await da.judging.criteria(chair, ED)).find((c) => c.label === "Extra")!;
  await da.judging.updateCriterion(chair, extra.id, {
    group: "oral:talk",
    label: "Renamed",
  });
  await assert.rejects(da.judging.removeCriterion(judge(1), extra.id), ForbiddenError);
  await da.judging.removeCriterion(chair, extra.id);
  assert.equal((await da.judging.criteria(chair, ED)).length, 19);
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
    da.judging.assign(chair, {
      editionId: ED,
      abstractId: "e4",
      judgeId: "u-student",
    }),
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
  await da.judging.assign(chair, {
    editionId: ED,
    abstractId: "e4",
    judgeId: "j1",
  });
  assert.deepEqual(await da.judging.autoAssign(chair, ED), {
    assigned: 11,
    short: 0,
  });
  const board = await da.judging.board(chair, ED);
  for (const entry of board.entries) assert.equal(entry.judges.length, 3, entry.id);
  assert.deepEqual(
    board.judges.map((j) => j.assigned),
    [3, 3, 3, 3],
  );
  const pairs = board.entries.flatMap((e) => e.judges.map((j) => `${e.id} ${j.judgeId}`));
  for (const blocked of ["e1 j1", "e2 j2", "e3 j3"]) assert.ok(!pairs.includes(blocked), blocked);
  // A second run has nothing left to do; asking for more than there are free judges reports the shortfall.
  assert.deepEqual(await da.judging.autoAssign(chair, ED), {
    assigned: 0,
    short: 0,
  });
  assert.deepEqual(await da.judging.autoAssign(chair, ED, 4), {
    assigned: 1,
    short: 3,
  });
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
  // A talk gets the oral rubric.
  assert.equal(sheet.criteria.length, 9);
  assert.ok(sheet.criteria.every((c) => c.rubric === "oral"));
  assert.equal(sheet.total, 3);
});

test("a score sheet needs every item on its rubric's scale, and can change until judging closes", async () => {
  const assignmentId = await sheetId("j2", "e1");
  const { criteria } = await da.judgeScores.scoreSheet(judge(2), assignmentId);
  const all = (score: number) => Object.fromEntries(criteria.map((c) => [c.id, score]));
  const save = (scores: Record<string, number>) =>
    da.judgeScores.save(judge(2), { assignmentId, scores });
  await assert.rejects(save({ [criteria[0].id]: 4 }), ValidationError);
  await assert.rejects(save(all(7)), ValidationError);
  await assert.rejects(save(all(-1)), ValidationError);
  await assert.rejects(save(all(2.5)), ValidationError);
  await save(all(0));
  await save(all(5));
  assert.equal((await da.judgeScores.scoreSheet(judge(2), assignmentId)).scores[criteria[0].id], 5);
  // Once scoring has started that rubric keeps its items; the other still changes.
  await assert.rejects(da.judging.removeCriterion(chair, criteria[0].id), ValidationError);
  await da.judging.addCriterion(chair, ED, {
    group: "poster:impact",
    label: "Extra",
  });
  const extra = (await da.judging.criteria(chair, ED)).find((c) => c.label === "Extra")!;
  await da.judging.removeCriterion(chair, extra.id);

  await da.judging.setClosed(chair, ED, true);
  await assert.rejects(save(all(1)), DeadlinePassedError);
  await assert.rejects(
    da.judgeScores.declareConflict(judge(2), { assignmentId }),
    DeadlinePassedError,
  );
  await assert.rejects(da.judging.autoAssign(chair, ED), DeadlinePassedError);
  assert.equal((await da.judgeScores.scoreSheet(judge(2), assignmentId)).closed, true);
  await da.judging.setClosed(chair, ED, false);
  await save(all(6));
});

test("an entry that changes between oral and poster is scored again with the other rubric", async () => {
  const assignmentId = await sheetId("j2", "e1");
  const format = (value: string) =>
    d1.prepare("UPDATE abstract SET format = ? WHERE id = 'e1'").bind(value).run();
  await format("poster");
  const sheet = await da.judgeScores.scoreSheet(judge(2), assignmentId);
  assert.equal(sheet.criteria.length, 10);
  assert.deepEqual(sheet.scores, {});
  assert.equal(sheet.scored, false);
  const due = await da.reminders.openWork(chair, ED, "judge");
  assert.ok(due.find((p) => p.userId === "j2")!.open.some((o) => o.abstractId === "e1"));
  const results = await da.judgeScores.results(chair, ED);
  const e1 = results.groups.flatMap((g) => g.entries).find((e) => e.id === "e1")!;
  assert.deepEqual(e1.totals, []);
  // The poster scale starts at 1.
  await assert.rejects(
    da.judgeScores.save(judge(2), {
      assignmentId,
      scores: Object.fromEntries(sheet.criteria.map((c) => [c.id, 0])),
    }),
    ValidationError,
  );
  await format("oral");
  assert.equal((await da.judgeScores.scoreSheet(judge(2), assignmentId)).scored, true);
});

test("save and next, and reminders, pass over a scored entry and one with no format", async () => {
  const [e1, e3, e4] = await Promise.all(["e1", "e3", "e4"].map((id) => sheetId("j2", id)));
  const next = async (from: string) =>
    (await da.judgeScores.scoreSheet(judge(2), from)).nextAssignmentId;
  const open = async () =>
    (await da.reminders.openWork(chair, ED, "judge"))
      .find((p) => p.userId === "j2")!
      .open.map((o) => o.abstractId)
      .sort();
  const format = (id: string, value: string | null) =>
    d1.prepare("UPDATE abstract SET format = ? WHERE id = ?").bind(value, id).run();
  // e1 is scored, so from e3 the only other sheet to score is e4.
  assert.equal(await next(e3), e4);
  await format("e4", null);
  assert.equal(await next(e3), null);
  assert.deepEqual(await open(), ["e3"]);
  await format("e4", "oral");
  // e1's scores were given under the oral rubric, so as a poster it is to be scored again.
  await format("e1", "poster");
  assert.equal(await next(e4), e1);
  assert.deepEqual(await open(), ["e1", "e3", "e4"]);
  await format("e1", "oral");
});

test("a judge whose scores no longer count after a format change may declare a conflict", async () => {
  const assignmentId = await sheetId("j3", "e4");
  await scoreAll(judge(3), "e4", 3);
  const declare = () => da.judgeScores.declareConflict(judge(3), { assignmentId });
  // The page offers to step away only when the sheet is not scored, as the refusal does.
  assert.equal((await da.judgeScores.scoreSheet(judge(3), assignmentId)).scored, true);
  await assert.rejects(declare(), ValidationError);
  await d1.prepare("UPDATE abstract SET format = 'poster' WHERE id = 'e4'").run();
  assert.equal((await da.judgeScores.scoreSheet(judge(3), assignmentId)).scored, false);
  await declare();
  assert.equal(await sheetId("j3", "e4"), "");
  // Put the meeting back as the cases below expect it.
  await d1.batch([
    d1.prepare("UPDATE abstract SET format = 'oral' WHERE id = 'e4'"),
    d1.prepare("DELETE FROM judge_conflict WHERE judge_id = 'j3' AND abstract_id = 'e4'"),
  ]);
  await da.judging.assign(chair, {
    editionId: ED,
    abstractId: "e4",
    judgeId: "j3",
  });
});

test("a blank score is left out of a posted sheet, never read as zero", () => {
  assert.deepEqual(
    postedScores([
      ["score-a", ""],
      ["score-b", " "],
      ["score-c", "0"],
      ["score-d", "4"],
      ["comment", "5"],
    ]),
    { c: 0, d: 4 },
  );
});

test("a conflict that appears after assignment still blocks scoring, and a declared one removes the assignment", async () => {
  await d1.prepare("UPDATE abstract SET mentor_email = 'j4@example.com' WHERE id = 'e3'").run();
  await assert.rejects(scoreAll(judge(4), "e3", 4), ConflictOfInterestError);
  await d1.prepare("UPDATE abstract SET mentor_email = NULL WHERE id = 'e3'").run();

  const assignmentId = await sheetId("j1", "e2");
  await da.judgeScores.declareConflict(judge(1), {
    assignmentId,
    note: "Former student",
  });
  assert.equal(await sheetId("j1", "e2"), "");
  await assert.rejects(
    da.judging.assign(chair, {
      editionId: ED,
      abstractId: "e2",
      judgeId: "j1",
    }),
    ConflictOfInterestError,
  );
  assert.deepEqual(await da.judging.autoAssign(chair, ED), {
    assigned: 0,
    short: 1,
  });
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
  const { groups } = await da.judgeScores.results(chair, ED);
  assert.deepEqual(
    groups.map((g) => `${g.level} ${g.format} ${g.maxTotal}`),
    ["undergraduate oral 54", "undergraduate poster 50", "graduate oral 54", "graduate poster 50"],
  );
  const oral = groups[0].entries;
  assert.deepEqual(
    oral.map((e) => [e.id, e.rank, e.mean, e.judges.length, e.short]),
    [
      ["e1", 1, 54, 1, true],
      ["e4", 2, 36, 3, false],
      ["e3", null, null, 0, true],
    ],
  );
  assert.deepEqual(oral[1].totals, [45, 36, 27]);
  assert.equal(oral[1].judges[0].comment, "Clear and confident.");
  assert.deepEqual(
    groups[3].entries.map((e) => e.id),
    ["e2"],
  );
});

test("an award for one topic ranks that topic's entries on their own", async () => {
  await d1.batch([
    d1.prepare(
      "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('cat-m', 'ed-a', 'Medical Microbiology: Viruses', 1)",
    ),
    d1.prepare("UPDATE abstract SET category_id = 'cat-m' WHERE id = 'e4'"),
    d1.prepare(
      "INSERT INTO award (id, slug, name, for_students, description, sort_order, created_at, updated_at) VALUES ('aw-med', 'med', 'Sample Medical Award', 1, 'Recognizes outstanding Oral Presentation of Undergraduate Student research in Medical Microbiology.', 1, 1, 1), ('aw-oral', 'oral', 'Sample Oral Award', 1, 'Recognizes outstanding Oral Presentation of Undergraduate Student research.', 2, 1, 1)",
    ),
  ]);
  const { groups } = await da.judgeScores.results(chair, ED);
  assert.deepEqual(
    groups
      .filter((g) => g.level === "undergraduate" && g.format === "oral")
      .map((g) => [g.topic, g.awardId, g.entries.map((e) => `${e.rank} ${e.id}`)]),
    [
      ["Medical Microbiology", "aw-med", ["1 e4"]],
      ["Other Topics", "aw-oral", ["1 e1", "null e3"]],
    ],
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
      "SELECT a.id AS id, a.judge_id AS judge_id FROM judge_assignment a JOIN judging_score s ON s.assignment_id = a.id LIMIT 1",
    )
    .first<{ id: string; judge_id: string }>();
  assert.ok(scored, "an earlier case left a scored sheet");
  const who = {
    userId: scored.judge_id,
    grants: [{ role: "judge", editionId: ED }],
  } as Actor;
  await assert.rejects(
    da.judgeScores.declareConflict(who, { assignmentId: scored.id }),
    ValidationError,
  );
  const kept = await d1
    .prepare("SELECT COUNT(*) AS n FROM judging_score WHERE assignment_id = ?")
    .bind(scored.id)
    .first<{ n: number }>();
  assert.ok((kept?.n ?? 0) > 0);
});
