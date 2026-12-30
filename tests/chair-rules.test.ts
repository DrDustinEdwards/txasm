import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError, NotFoundError, ValidationError } from "../app/lib/data-access";
import { openTestData } from "./d1";
import { actingBefore } from "./racing-db";

// What a chair may and may not do: a withdrawn abstract is closed to everyone, a chair does not run the review of an
// abstract they wrote, and the chair landing lists only the meetings a chair has.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed" }] } as Actor;
const chair2: Actor = { userId: "u-chair2", grants: [{ role: "chair", editionId: "ed" }] } as Actor;
const author: Actor = { userId: "u-sub", grants: [] } as Actor;
const reviewer: Actor = {
  userId: "u-rev",
  grants: [{ role: "reviewer", editionId: "ed" }],
} as Actor;

before(async () => {
  ({ mf, da } = await openTestData());
  const db = await mf.getD1Database("DB");
  const abstractSql = (id: string, submitter: string, status: string, title = id) =>
    db.prepare(
      `INSERT INTO abstract (id, edition_id, submitter_id, title, status, submitted_at, created_at, updated_at) VALUES ('${id}', 'ed', '${submitter}', '${title}', '${status}', 1, 1, 1)`,
    );
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 1, 1), ('u-chair', 'chair@example.com', 1, 1), ('u-chair2', 'chair2@example.com', 1, 1), ('u-sub', 'sub@example.com', 1, 1), ('u-rev', 'rev@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed', 'spring-2027', 'Spring meeting', 'spring', 2027, 'review', 1, 1), ('ed-other', 'fall-2027', 'Fall meeting', 'fall', 2027, 'draft', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g1', 'u-rev', 'reviewer', 'ed', 'active', 1), ('g2', 'u-chair', 'chair', 'ed', 'active', 1), ('g3', 'u-chair2', 'chair', 'ed', 'active', 1)",
    ),
    abstractSql("a-open", "u-sub", "submitted"),
    abstractSql("a-gone", "u-sub", "withdrawn"),
    abstractSql("a-mine", "u-chair", "submitted"),
    abstractSql("a-coauthored", "u-sub", "submitted"),
    // The chair is a co-author by the address on the line, not as the submitter.
    db.prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, created_at) VALUES ('au1', 'a-coauthored', 'Chai', 'Rman', 'Chair@Example.com', 0, 1)",
    ),
  ]);
});

after(() => mf.dispose());

test("a withdrawn abstract cannot be edited, by its author or by a chair", async () => {
  await assert.rejects(
    da.abstracts.update(author, "a-gone", { title: "Changed" }),
    (error) => error instanceof ValidationError && /withdrawn/.test(error.message),
  );
  await assert.rejects(
    da.abstracts.update(chair, "a-gone", { title: "Changed" }),
    (error) => error instanceof ValidationError && /withdrawn/.test(error.message),
  );
  await assert.rejects(
    da.abstracts.update(chair, "a-gone", {}, { affiliations: [], authors: [] }),
    (error) => error instanceof ValidationError && /withdrawn/.test(error.message),
  );
});

test("a withdrawn abstract cannot be given a reviewer, singly or in bulk", async () => {
  await assert.rejects(
    da.reviews.assignReviewer(chair2, { abstractId: "a-gone", reviewerId: "u-rev" }),
    (error) => error instanceof ValidationError && /withdrew/.test(error.message),
  );
  const bulk = await da.chairTools.assignMany(chair2, {
    editionId: "ed",
    abstractIds: ["a-gone", "a-open"],
    reviewerId: "u-rev",
  });
  assert.equal(bulk.assigned, 1);
  assert.equal(bulk.skipped[0]?.abstractId, "a-gone");
});

test("a reviewer's queue leaves out an abstract the author withdrew", async () => {
  const db = await mf.getD1Database("DB");
  await db
    .prepare(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_by_id, assigned_at, created_at) VALUES ('ra-gone', 'ed', 'a-gone', 'u-rev', 'u-chair2', 1, 1)",
    )
    .run();
  const queue = await da.reviews.listAssignedAll(reviewer);
  assert.deepEqual(
    queue.map((q) => q.abstractId),
    ["a-open"],
  );
});

test("a chair cannot assign reviewers to an abstract they wrote or submitted", async () => {
  for (const abstractId of ["a-mine", "a-coauthored"]) {
    await assert.rejects(
      da.reviews.assignReviewer(chair, { abstractId, reviewerId: "u-rev" }),
      (error) => error instanceof ValidationError && /your own abstract/i.test(error.message),
    );
  }
  const bulk = await da.chairTools.assignMany(chair, {
    editionId: "ed",
    abstractIds: ["a-mine", "a-open"],
    reviewerId: "u-rev",
  });
  assert.equal(
    bulk.skipped.find((s) => s.abstractId === "a-mine")?.reason.includes("own abstract"),
    true,
  );
});

test("another chair or an admin can run the review of a chair's abstract", async () => {
  const assigned = await da.reviews.assignReviewer(chair2, {
    abstractId: "a-mine",
    reviewerId: "u-rev",
  });
  assert.equal(assigned.abstractId, "a-mine");
  const decided = await da.decisions.setDecision(admin, {
    abstractId: "a-coauthored",
    outcome: "accept",
    presentationType: "poster",
  });
  assert.equal(decided?.outcome, "accept");
});

test("a chair cannot decide, bulk accept or release the decision on their own abstract", async () => {
  await assert.rejects(
    da.decisions.setDecision(chair, { abstractId: "a-mine", outcome: "reject" }),
    (error) => error instanceof ValidationError && /your own abstract/i.test(error.message),
  );
  const bulk = await da.chairTools.acceptMany(chair, {
    editionId: "ed",
    abstractIds: ["a-mine"],
    presentationType: "poster",
  });
  assert.equal(bulk.decided, 0);
  // Another chair stages it; the author-chair's release leaves it for someone else.
  await da.decisions.setDecision(chair2, {
    abstractId: "a-mine",
    outcome: "accept",
    presentationType: "oral",
  });
  const sent: string[] = [];
  const mine = await da.decisions.releaseDecisions(chair, "ed", async (payload) => {
    sent.push(payload.title);
    return { sent: true };
  });
  assert.equal(mine.held, 2);
  assert.equal(mine.released, 0);
  const rows = await da.decisions.listForEdition(chair, "ed");
  assert.equal(rows.find((r) => r.id === "a-mine")?.own, true);
  assert.equal(rows.find((r) => r.id === "a-open")?.own, false);
  const theirs = await da.decisions.releaseDecisions(chair2, "ed", async () => ({ sent: true }));
  assert.equal(theirs.held, 0);
  assert.equal(theirs.released >= 1, true);
});

test("the chair landing lists the meetings a chair has, and refuses anyone else", async () => {
  const mine = await da.editions.listForChair(chair);
  assert.deepEqual(
    mine.map((e) => e.id),
    ["ed"],
  );
  const all = await da.editions.listForChair(admin);
  assert.equal(all.length, 2);
  await assert.rejects(da.editions.listForChair(author), ForbiddenError);
  await assert.rejects(da.editions.listForChair(reviewer), ForbiddenError);
});

test("a draft meeting is not open to a member, only to its chair or an admin", async () => {
  await assert.rejects(da.editions.getForMember(author, "fall-2027"), NotFoundError);
  assert.equal((await da.editions.getForMember(admin, "fall-2027")).id, "ed-other");
  assert.equal((await da.editions.getForMember(author, "spring-2027")).id, "ed");
});

test("removing a reviewer whose review was sent that moment says so and keeps the review", async () => {
  const db = await mf.getD1Database("DB");
  const made = await da.reviews.assignReviewer(admin, {
    abstractId: "a-coauthored",
    reviewerId: "u-rev",
  });
  const racing = actingBefore(db, /delete from "review_assignment"/i, () =>
    db
      .prepare(
        `INSERT INTO review (id, assignment_id, edition_id, abstract_id, reviewer_id, recommendation, status, submitted_at, created_at, updated_at) VALUES ('rv-late', '${made.id}', 'ed', 'a-coauthored', 'u-rev', 'accept', 'submitted', 1, 1, 1)`,
      )
      .run(),
  );
  await assert.rejects(racing.reviews.unassign(admin, { assignmentId: made.id }), /just now/);
});

test("a review sent from one window does not write over one sent that moment from another", async () => {
  const db = await mf.getD1Database("DB");
  const made = await da.reviews
    .assignReviewer(admin, { abstractId: "a-mine", reviewerId: "u-rev" })
    .catch(() =>
      db
        .prepare("SELECT id FROM review_assignment WHERE abstract_id = 'a-mine'")
        .first<{ id: string }>(),
    );
  assert.ok(made);
  await db.batch([
    db.prepare("DELETE FROM decision_release WHERE abstract_id = 'a-mine'"),
    db.prepare("DELETE FROM decision WHERE abstract_id = 'a-mine'"),
  ]);
  const send = { assignmentId: made.id, recommendation: "accept" as const };
  await da.reviews.submit(reviewer, send);
  const racing = actingBefore(db, /^$/, () =>
    db.prepare("UPDATE review SET submitted_at = 5 WHERE assignment_id = ?").bind(made.id).run(),
  );
  await assert.rejects(racing.reviews.submit(reviewer, send), /while you were sending/);
});

test("a release refuses a count of decisions the page did not show", async () => {
  await assert.rejects(
    da.decisions.releaseDecisions(chair2, "ed", async () => ({ sent: true }), 99),
    /have changed/,
  );
});

test("a reminder leaves out an abstract its reviewer turns out to have written", async () => {
  const db = await mf.getD1Database("DB");
  const titles = async () =>
    (await da.reminders.openWork(admin, "ed", "reviewer")).flatMap((person) =>
      person.open.map((o) => o.abstractId),
    );
  await db.prepare("DELETE FROM review WHERE abstract_id = 'a-open'").run();
  assert.equal((await titles()).includes("a-open"), true);
  await db
    .prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, created_at) VALUES ('au-late', 'a-open', 'Re', 'View', 'rev@example.com', 0, 1)",
    )
    .run();
  assert.equal((await titles()).includes("a-open"), false);
});
