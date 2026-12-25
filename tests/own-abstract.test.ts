import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  ConflictOfInterestError,
  DeadlinePassedError,
  ForbiddenError,
  ValidationError,
} from "../app/lib/data-access";
import { ownAbstractIds } from "../app/lib/data-access/own-abstract";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../app/db/schema";
import { openTestData } from "./d1";

// A chair who is an author or the submitter of an abstract gets the author's view of it and nothing more, by every
// door: reads, edits, decisions, mail, exports and judging. An admin, or a chair with no tie to it, handles it.
let mf: Miniflare;
let d1: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const db = () => drizzle(d1, { schema });
const ED = "ed";
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: ED }] } as Actor;
const chair2: Actor = { userId: "u-chair2", grants: [{ role: "chair", editionId: ED }] } as Actor;

// a-sub: the chair submitted it. a-user: the chair is an author by account. a-addr: by the account's address.
// a-second: by a second address on the person record. a-name: listed by name only. a-person: by the matched person.
// a-mentor: the chair is the faculty mentor named on it (by a second address). a-other: nothing to do with the chair.
const OWN = ["a-sub", "a-user", "a-addr", "a-second", "a-name", "a-person", "a-mentor"];
const ALL = [...OWN, "a-other"];

before(async () => {
  ({ mf, da } = await openTestData());
  d1 = await mf.getD1Database("DB");
  const abstract = (id: string, submitter: string) =>
    d1.prepare(
      `INSERT INTO abstract (id, edition_id, submitter_id, title, status, level, format, in_competition, submitted_at, created_at, updated_at) VALUES ('${id}', '${ED}', '${submitter}', 'Title ${id}', 'under_review', 'graduate', 'oral', 1, 1, 1, 1)`,
    );
  await d1.batch([
    d1.prepare(
      "INSERT INTO user (id, email, name, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 'Admin', 1, 1), ('u-chair', 'chair@example.com', 'Chair', 1, 1), ('u-chair2', 'chair2@example.com', 'Chair Two', 1, 1), ('u-sub', 'sub@example.com', 'Sub', 1, 1), ('u-rev', 'rev@example.com', 'Rev', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed', 'spring-2027', 'Spring meeting', 'spring', 2027, 'review', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g1', 'u-rev', 'reviewer', 'ed', 'active', 1), ('g2', 'u-chair', 'chair', 'ed', 'active', 1), ('g3', 'u-chair2', 'chair', 'ed', 'active', 1)",
    ),
    d1.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-chair', 'Chai Rman', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO person_email (id, person_id, email, created_at) VALUES ('pe1', 'p-chair', 'chair@example.com', 1), ('pe2', 'p-chair', 'chair.home@example.org', 1)",
    ),
    d1.prepare(
      "INSERT INTO person_name (id, person_id, name, normalized, created_at) VALUES ('pn1', 'p-chair', 'Chai Rman', 'chai rman', 1)",
    ),
    abstract("a-sub", "u-chair"),
    ...["a-user", "a-addr", "a-second", "a-name", "a-person", "a-mentor", "a-other"].map((id) =>
      abstract(id, "u-sub"),
    ),
    d1.prepare(
      `INSERT INTO author (id, abstract_id, user_id, first_name, last_name, email, person_id, ordinal, created_at) VALUES
       ('au1', 'a-user', 'u-chair', 'C', 'R', NULL, NULL, 0, 1),
       ('au2', 'a-addr', NULL, 'C', 'R', 'Chair@Example.com', NULL, 0, 1),
       ('au3', 'a-second', NULL, 'C', 'R', 'CHAIR.HOME@example.org', NULL, 0, 1),
       ('au4', 'a-name', NULL, 'Chai', 'Rman', NULL, NULL, 0, 1),
       ('au5', 'a-person', NULL, 'X', 'Y', NULL, 'p-chair', 0, 1),
       ('au6', 'a-other', NULL, 'Chai', 'Rman', 'someone@else.org', NULL, 0, 1)`,
    ),
    d1.prepare(
      "UPDATE abstract SET mentor_name = 'Chai Rman', mentor_email = 'Chair.Home@example.org' WHERE id = 'a-mentor'",
    ),
    // Every abstract has one submitted review with a confidential comment, one reviewer assigned, a staged decision.
    ...ALL.flatMap((id) => [
      d1.prepare(
        `INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_by_id, assigned_at, created_at) VALUES ('ra-${id}', '${ED}', '${id}', 'u-rev', 'u-chair2', 1, 1)`,
      ),
      d1.prepare(
        `INSERT INTO review (id, assignment_id, abstract_id, edition_id, reviewer_id, recommendation, overall_comment, confidential_comment, status, submitted_at, created_at, updated_at) VALUES ('rv-${id}', 'ra-${id}', '${id}', '${ED}', 'u-rev', 'reject', 'shared', 'CONFIDENTIAL', 'submitted', 1, 1, 1)`,
      ),
      d1.prepare(
        `INSERT INTO decision (id, edition_id, abstract_id, outcome, presentation_type, decided_by_id, decided_at, created_at, updated_at) VALUES ('d-${id}', '${ED}', '${id}', 'accept', 'oral', 'u-chair2', 1, 1, 1)`,
      ),
    ]),
  ]);
});

after(() => mf.dispose());

test("a chair's own abstracts are found by submitter, account, every address, the person and a bare name", async () => {
  assert.deepEqual([...(await ownAbstractIds(db(), chair, ALL))].sort(), [...OWN].sort());
  assert.equal((await ownAbstractIds(db(), chair2, ALL)).size, 0);
  assert.equal((await ownAbstractIds(db(), admin, ALL)).size, 0);
});

const refusedAsOwn = (error: unknown) =>
  (error instanceof ValidationError && /your own abstract/i.test(error.message)) ||
  error instanceof ForbiddenError;

test("a chair cannot read the reviews of their own abstract, another chair and an admin can", async () => {
  for (const id of OWN) {
    await assert.rejects(da.reviews.listForAbstract(chair, id), refusedAsOwn, id);
  }
  const theirs = await da.reviews.listForAbstract(chair, "a-other");
  assert.equal(theirs[0]?.confidentialComment, "CONFIDENTIAL");
  for (const who of [chair2, admin]) {
    for (const id of ALL) {
      assert.equal(
        (await da.reviews.listForAbstract(who, id))[0]?.confidentialComment,
        "CONFIDENTIAL",
      );
    }
  }
});

test("who reviews a chair's own abstract, and how many reviews it has, are not shown to them", async () => {
  const seats = await da.reviews.listAssignmentsForEdition(chair, ED);
  assert.deepEqual(
    seats.map((s) => s.abstractId),
    ["a-other"],
  );
  assert.equal((await da.reviews.listAssignmentsForEdition(chair2, ED)).length, ALL.length);
  const rows = await da.abstracts.listForEdition(chair, ED);
  for (const row of rows) {
    assert.equal(row.reviewCount, row.own ? 0 : 1, row.id);
    assert.equal(row.assignmentCount, row.own ? 0 : 1, row.id);
  }
  assert.deepEqual(
    rows
      .filter((r) => r.own)
      .map((r) => r.id)
      .sort(),
    [...OWN].sort(),
  );
});

test("a chair cannot clear or set the decision on their own abstract", async () => {
  for (const id of OWN) {
    await assert.rejects(da.decisions.clearDecision(chair, id), refusedAsOwn, id);
    await assert.rejects(
      da.decisions.setDecision(chair, { abstractId: id, outcome: "reject" }),
      refusedAsOwn,
      id,
    );
  }
  const stillThere = await d1.prepare("SELECT count(*) AS n FROM decision").first<{ n: number }>();
  assert.equal(stillThere?.n, ALL.length);
});

test("a chair reads their own abstract's decision as its author does: nothing until it is released", async () => {
  assert.equal(await da.decisions.getForAbstract(chair, "a-sub"), null);
  await assert.rejects(da.decisions.getForAbstract(chair, "a-user"), ForbiddenError);
  assert.equal((await da.decisions.getForAbstract(chair, "a-other"))?.outcome, "accept");
  assert.equal((await da.decisions.getForAbstract(chair2, "a-sub"))?.outcome, "accept");
  const rows = await da.decisions.listForEdition(chair, ED);
  for (const row of rows) {
    assert.equal(row.reviewCount, row.own ? 0 : 1, row.id);
    assert.equal(row.decision === null, row.own, row.id);
  }
});

test("the export hides a chair's own staged decision", async () => {
  const mine = await da.chairTools.listForExport(chair, ED);
  const byTitle = new Map(mine.map((r) => [r.title, r.outcome]));
  assert.equal(byTitle.get("Title a-sub"), null);
  assert.equal(byTitle.get("Title a-name"), null);
  assert.equal(byTitle.get("Title a-other"), "accept");
  const theirs = await da.chairTools.listForExport(chair2, ED);
  assert.equal(
    theirs.every((r) => r.outcome === "accept"),
    true,
  );
});

test("a chair edits an abstract they wrote only by the author's rules, never past review", async () => {
  // The submitter: the meeting has moved to review, so the abstract is past the author's hands, even the chair's.
  await assert.rejects(
    da.abstracts.update(chair, "a-sub", { title: "Changed" }),
    (error) => error instanceof DeadlinePassedError,
  );
  await assert.rejects(
    da.abstracts.update(chair, "a-sub", {}, { affiliations: [], authors: [] }),
    (error) => error instanceof DeadlinePassedError,
  );
  // A co-author who did not submit it is no more than a co-author: not theirs to edit or read for editing.
  for (const id of ["a-user", "a-addr", "a-second", "a-name", "a-person"]) {
    await assert.rejects(da.abstracts.update(chair, id, { title: "Changed" }), ForbiddenError, id);
    await assert.rejects(da.abstracts.getForEdit(chair, id), ForbiddenError, id);
  }
  // Another chair or an admin still may.
  assert.equal(
    (await da.abstracts.update(chair2, "a-sub", { title: "By chair 2" })).title,
    "By chair 2",
  );
  assert.equal(
    (await da.abstracts.update(admin, "a-user", { title: "By admin" })).title,
    "By admin",
  );
  assert.equal(
    (await da.abstracts.update(chair, "a-other", { title: "Not theirs" })).title,
    "Not theirs",
  );
  const edit = await da.abstracts.getForEdit(chair, "a-sub");
  assert.equal(edit.asChair, false);
  assert.equal((await da.abstracts.getForEdit(chair2, "a-sub")).asChair, true);
});

test("a chair who submitted an abstract still edits their own draft inside the submission window", async () => {
  await d1.prepare("UPDATE abstract SET status = 'draft' WHERE id = 'a-sub'").run();
  await d1.prepare("UPDATE edition SET status = 'submission_open' WHERE id = 'ed'").run();
  assert.equal(
    (await da.abstracts.update(chair, "a-sub", { title: "Draft edit" })).title,
    "Draft edit",
  );
  await d1.prepare("UPDATE edition SET status = 'review' WHERE id = 'ed'").run();
  await assert.rejects(
    da.abstracts.update(chair, "a-sub", { title: "Late" }),
    (error) => error instanceof DeadlinePassedError,
  );
  await d1.prepare("UPDATE abstract SET status = 'under_review' WHERE id = 'a-sub'").run();
});

test("a chair cannot mail the decision of their own abstract, and a release by them leaves it", async () => {
  await d1.batch([
    d1.prepare(
      "INSERT INTO decision_release (abstract_id, edition_id, released_by_id, released_at) VALUES ('a-sub', 'ed', 'u-chair2', 1), ('a-other', 'ed', 'u-chair2', 1)",
    ),
  ]);
  const sent: string[] = [];
  const send = async (payload: { title: string }) => {
    sent.push(payload.title);
    return { sent: true as const };
  };
  await assert.rejects(da.decisions.notifyAuthor(chair, "a-sub", send), refusedAsOwn);
  const run = await da.decisions.releaseDecisions(chair, ED, send);
  assert.equal(sent.includes("Title a-sub"), false);
  assert.equal(run.failed, 0);
  assert.deepEqual(sent, ["Not theirs"]);
  // Another chair mails it.
  assert.equal((await da.decisions.notifyAuthor(chair2, "a-sub", send)).sent, true);
});

test("a chair gets no judges' names or scores for their own entry, and cannot seat or remove judges", async () => {
  await d1.prepare("UPDATE abstract SET status = 'accepted'").run();
  const board = await da.judging.board(chair, ED);
  const own = board.entries.find((e) => e.id === "a-sub");
  assert.equal(own?.own, true);
  assert.deepEqual(own?.judges, []);
  assert.deepEqual(own?.free, []);
  await assert.rejects(
    da.judging.assign(chair, { editionId: ED, abstractId: "a-sub", judgeId: "u-rev" }),
    refusedAsOwn,
  );
  const results = await da.judgeScores.results(chair, ED);
  const shown = results.groups.flatMap((g) => g.entries.map((e) => e.id));
  assert.equal(shown.includes("a-sub"), false);
  assert.equal(shown.includes("a-other"), true);
  const full = await da.judgeScores.results(chair2, ED);
  assert.equal(full.groups.flatMap((g) => g.entries.map((e) => e.id)).includes("a-sub"), true);
});

test("whoever wrote, submitted, or mentors an abstract does not review it, by any door", async () => {
  await d1.batch([
    d1.prepare("UPDATE abstract SET status = 'under_review'"),
    d1.prepare("DELETE FROM decision_release"),
    d1.prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g-cr', 'u-chair', 'reviewer', 'ed', 'active', 1)",
    ),
  ]);
  for (const abstractId of OWN) {
    await assert.rejects(
      da.reviews.assignReviewer(chair2, { abstractId, reviewerId: "u-chair" }),
      ConflictOfInterestError,
      abstractId,
    );
  }
  const bulk = await da.chairTools.assignMany(chair2, {
    editionId: ED,
    abstractIds: ALL,
    reviewerId: "u-chair",
  });
  assert.equal(bulk.assigned, 1);
  assert.deepEqual(bulk.skipped.map((s) => s.abstractId).sort(), [...OWN].sort());
  assert.ok(bulk.skipped.every((s) => /author or the mentor/.test(s.reason)));

  // Named as the mentor after they were assigned: their review is refused.
  const assignment = await d1
    .prepare(
      "SELECT id FROM review_assignment WHERE abstract_id = 'a-other' AND reviewer_id = 'u-chair'",
    )
    .first<{ id: string }>();
  const reviewer = {
    userId: "u-chair",
    grants: [{ role: "reviewer", editionId: ED }],
  } as Actor;
  const review = { assignmentId: assignment!.id, recommendation: "accept" as const };
  await da.reviews.submit(reviewer, review);
  await d1
    .prepare("UPDATE abstract SET mentor_email = 'chair.home@example.org' WHERE id = 'a-other'")
    .run();
  await assert.rejects(da.reviews.submit(reviewer, review), ConflictOfInterestError);
});
