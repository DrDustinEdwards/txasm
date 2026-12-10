import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import {
  type Actor,
  ConflictOfInterestError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  getDataAccess,
} from "../app/lib/data-access";
import { applyMigrations } from "./d1";
import { withdrawingBefore } from "./racing-db";

// A review and its scores are one write: a rubric with more criteria than D1 binds in one
// insert still saves, and a failure part way leaves no review behind.
let mf: Miniflare;
let d1: D1Database;
let dataAccess: ReturnType<typeof getDataAccess>;

const CRITERIA = 40;
const reviewer: Actor = {
  userId: "u-reviewer",
  grants: [{ role: "reviewer", editionId: "ed-a" }],
} as Actor;
const revoked: Actor = { userId: "u-reviewer", grants: [] } as Actor;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-a" }] } as Actor;
const admin: Actor = { userId: "u-chair", grants: [{ role: "admin", editionId: null }] } as Actor;
const author: Actor = { userId: "u-author", grants: [] } as Actor;
const criterionIds = Array.from({ length: CRITERIA }, (_, i) => `c-${i}`);

before(async () => {
  mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok') } }",
    d1Databases: ["DB"],
  });
  const db = await mf.getD1Database("DB");
  d1 = db as unknown as D1Database;
  await applyMigrations(db);
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-reviewer', 'reviewer@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-author', 'author@example.com', 1, 1), ('u-chair', 'chair@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-a', 'spring-2026', 'Sample meeting', 'spring', 2026, 'scheduled', 1, 1), ('ed-b', 'fall-2026', 'Other meeting', 'fall', 2026, 'scheduled', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('cat-a', 'ed-a', 'Sample topic', 1), ('cat-b', 'ed-b', 'Other topic', 1)",
    ),
    db.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('a-1', 'ed-a', 'u-author', 'Second abstract', 'submitted', 1, 1), ('a-draft', 'ed-a', 'u-author', 'Draft abstract', 'draft', 1, 1), ('a-2', 'ed-a', 'u-author', 'Third abstract', 'submitted', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, is_presenting, created_at) VALUES ('au-1', 'a-1', 'Sam', 'Author', 'Reviewer@Example.com', 1, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('a-0', 'ed-a', 'u-reviewer', 'Sample abstract', 'accepted', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('as-0', 'ed-a', 'a-0', 'u-reviewer', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('as-2', 'ed-a', 'a-2', 'u-reviewer', 1, 1)",
    ),
    ...criterionIds.map((id) =>
      db
        .prepare(
          "INSERT INTO rubric_criterion (id, edition_id, label, created_at) VALUES (?, 'ed-a', 'Sample criterion', 1)",
        )
        .bind(id),
    ),
  ]);
  dataAccess = getDataAccess({ DB: db } as unknown as Env);
});

after(async () => {
  await mf.dispose();
});

const count = async (table: string) =>
  (await d1.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

test("a review with more scores than one insert can bind saves whole", async () => {
  const submission = {
    assignmentId: "as-0",
    recommendation: "accept" as const,
    scores: criterionIds.map((criterionId) => ({ criterionId, score: 3 })),
  };
  await dataAccess.reviews.submit(reviewer, submission);
  assert.equal(await count("review"), 1);
  assert.equal(await count("review_score"), CRITERIA);
  await dataAccess.reviews.submit(reviewer, { ...submission, recommendation: "revise" });
  assert.equal(await count("review"), 1);
  assert.equal(await count("review_score"), CRITERIA);
});

test("a submit that fails on its scores leaves no review without them", async () => {
  await d1.batch([
    d1.prepare("DELETE FROM review"),
    d1.prepare("UPDATE review_assignment SET status = 'assigned'"),
  ]);
  await assert.rejects(
    dataAccess.reviews.submit(reviewer, {
      assignmentId: "as-0",
      recommendation: "accept",
      scores: [
        { criterionId: "c-0", score: 3 },
        { criterionId: "c-0", score: 4 },
      ],
    }),
    (error) => error instanceof ValidationError && /once/.test(error.message),
  );
  assert.equal(await count("review"), 0);
  assert.equal(await count("review_score"), 0);
  const assignment = await d1
    .prepare("SELECT status FROM review_assignment")
    .first<{ status: string }>();
  assert.equal(assignment?.status, "assigned");
});

test("a reviewer whose grant was revoked can neither open nor submit an assignment", async () => {
  await assert.rejects(dataAccess.reviews.getAssignmentForReview(revoked, "as-0"), ForbiddenError);
  await assert.rejects(
    dataAccess.reviews.submit(revoked, {
      assignmentId: "as-0",
      recommendation: "accept",
      scores: [],
    }),
    ForbiddenError,
  );
});

test("an assigned reviewer cannot open the edit form that carries author emails", async () => {
  await assert.rejects(dataAccess.abstracts.getForEdit(reviewer, "a-2"), ForbiddenError);
  assert.ok(await dataAccess.abstracts.getForEdit(author, "a-2"));
});

test("the conflict check on an author's email ignores case", async () => {
  await assert.rejects(
    dataAccess.reviews.assignReviewer(chair, { abstractId: "a-1", reviewerId: "u-reviewer" }),
    ConflictOfInterestError,
  );
});

test("a topic from another meeting is dropped from an abstract", async () => {
  await dataAccess.abstracts.update(chair, "a-1", { categoryId: "cat-a" });
  assert.equal(
    (await dataAccess.abstracts.update(chair, "a-1", { categoryId: "cat-b" })).categoryId,
    null,
  );
});

test("a decision stays staged and hidden until released, then moves the status", async () => {
  const status = async (id: string) =>
    (await d1
      .prepare("SELECT status FROM abstract WHERE id = ?")
      .bind(id)
      .first<{ status: string }>())!.status;
  const send = async () => ({ sent: false as const, code: "not_configured" });
  const accept = {
    abstractId: "a-1",
    outcome: "accept" as const,
    presentationType: "oral" as const,
  };
  await dataAccess.decisions.setDecision(chair, accept);
  assert.equal(await status("a-1"), "submitted");
  assert.equal(await dataAccess.decisions.getForAbstract(author, "a-1"), null);
  assert.equal((await dataAccess.decisions.listForMine(author)).size, 0);
  assert.equal((await dataAccess.decisions.getForAbstract(chair, "a-1"))?.outcome, "accept");
  await assert.rejects(dataAccess.decisions.notifyAuthor(chair, "a-1", send), ValidationError);

  await assert.rejects(
    dataAccess.decisions.releaseDecisions(reviewer, "ed-a", send),
    ForbiddenError,
  );
  const result = await dataAccess.decisions.releaseDecisions(chair, "ed-a", send);
  assert.equal(result.released, 1);
  assert.equal(await status("a-1"), "accepted");
  assert.equal((await dataAccess.decisions.getForAbstract(author, "a-1"))?.outcome, "accept");
  assert.equal((await dataAccess.decisions.releaseDecisions(chair, "ed-a", send)).released, 0);
  await assert.rejects(dataAccess.abstracts.submit(author, "a-1"), ValidationError);
  await assert.rejects(
    dataAccess.decisions.setDecision(chair, { abstractId: "a-1", outcome: "revise" }),
    ValidationError,
  );

  await dataAccess.decisions.clearDecision(chair, "a-1");
  assert.equal(await status("a-1"), "submitted");
  assert.equal(await dataAccess.decisions.getForAbstract(author, "a-1"), null);
  await assert.rejects(
    dataAccess.decisions.setDecision(chair, { ...accept, abstractId: "a-draft" }),
    ValidationError,
  );
});

test("a reviewer sees the other reviews only after submitting their own", async () => {
  const second: Actor = {
    userId: "u-reviewer2",
    grants: [{ role: "reviewer", editionId: "ed-a" }],
  } as Actor;
  await d1.batch([
    d1.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-reviewer2', 'reviewer2@example.com', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('as-0b', 'ed-a', 'a-0', 'u-reviewer2', 1, 1)",
    ),
  ]);
  await dataAccess.reviews.submit(second, {
    assignmentId: "as-0b",
    recommendation: "reject",
    overallComment: "<p>Shared note</p>",
    confidentialComment: "<p>Chairs only</p>",
    scores: [],
  });
  const others = async (a: Actor, id: string) =>
    (await dataAccess.reviews.getAssignmentForReview(a, id)).otherReviews;
  assert.deepEqual(await others(reviewer, "as-0"), []);

  await dataAccess.reviews.submit(reviewer, {
    assignmentId: "as-0",
    recommendation: "accept",
    scores: [],
  });
  const seen = await others(reviewer, "as-0");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].recommendation, "reject");
  assert.match(seen[0].overallComment ?? "", /Shared note/);
  assert.ok(!JSON.stringify(seen).includes("Chairs only"));
  assert.equal((await others(second, "as-0b")).length, 1);
});

test("the database refuses a decision that contradicts itself", async () => {
  const insert = (outcome: string, presentation: string | null, state: string, at: number | null) =>
    d1
      .prepare(
        "INSERT INTO decision (id, edition_id, abstract_id, outcome, presentation_type, decided_by_id, decided_at, notify_state, notified_at, created_at, updated_at) VALUES ('d-x', 'ed-a', 'a-2', ?, ?, 'u-chair', 1, ?, ?, 1, 1)",
      )
      .bind(outcome, presentation, state, at)
      .run();
  await assert.rejects(insert("accept", null, "none", null), /decision/);
  await assert.rejects(insert("reject", "oral", "none", null), /decision/);
  await insert("accept", "oral", "emailed", 1);
  await d1.prepare("DELETE FROM decision WHERE id = 'd-x'").run();
});

test("a brand image cannot be published", async () => {
  const doc = await dataAccess.documents.create(admin, {
    category: "brand_image",
    title: "Sample logo",
  });
  await assert.rejects(dataAccess.documents.publish(admin, doc.id), ValidationError);
  await assert.rejects(
    dataAccess.documents.update(admin, doc.id, { status: "published" }),
    ValidationError,
  );
});

test("a topic in use cannot be removed", async () => {
  await dataAccess.abstracts.update(chair, "a-1", { categoryId: "cat-a" });
  await assert.rejects(dataAccess.abstractCategories.remove(admin, "cat-a"), ValidationError);
});

test("a book generates again and reorders in one batch each", async () => {
  const first = await dataAccess.books.generate(chair, "ed-a");
  const again = await dataAccess.books.generate(chair, "ed-a");
  const entryIds = again.sections.flatMap((s) => s.entries.map((e) => e.entryId));
  assert.ok(entryIds.length > 0 && first.bookId === again.bookId);
  const reversed = [...entryIds].reverse();
  const view = await dataAccess.books.reorder(chair, "ed-a", {
    sections: [
      { sectionId: again.sections[0].sectionId, entryIds: reversed },
      ...again.sections.slice(1).map((s) => ({ sectionId: s.sectionId, entryIds: [] })),
    ],
  });
  assert.equal(view.sections.flatMap((s) => s.entries).length, entryIds.length);
});

test("the public program leaves out an abstract that is no longer accepted, the builder keeps it", async () => {
  const session = await dataAccess.programSessions.create(chair, {
    editionId: "ed-a",
    title: "Sample session",
  });
  await dataAccess.programItems.addAbstract(chair, { sessionId: session.id, abstractId: "a-0" });
  const shown = async () =>
    JSON.stringify(await dataAccess.programSessions.getPublicProgram("ed-a")).includes('"a-0"');
  assert.equal(await shown(), true);
  await d1.prepare("UPDATE abstract SET status = 'withdrawn' WHERE id = 'a-0'").run();
  assert.equal(await shown(), false);
  assert.equal((await dataAccess.programSessions.listForEdition(chair, "ed-a"))[0].items.length, 1);
});

test("a submitted review is never deleted as a side effect of an unassign or a conflict", async () => {
  const reviews = async () =>
    (await d1
      .prepare(
        "SELECT COUNT(*) AS n FROM review WHERE assignment_id = 'as-0' AND status = 'submitted'",
      )
      .first<{ n: number }>())!.n;
  assert.equal(await reviews(), 1);
  await assert.rejects(
    dataAccess.reviews.unassign(chair, { assignmentId: "as-0" }),
    ValidationError,
  );
  await assert.rejects(
    dataAccess.reviews.declareConflict(reviewer, { abstractId: "a-0", reason: "colleague" }),
    ValidationError,
  );
  assert.equal(await reviews(), 1);
});

test("a decision email that was refused is a failure, not an in-app notice", async () => {
  await dataAccess.decisions.setDecision(chair, {
    abstractId: "a-2",
    outcome: "accept",
    presentationType: "oral",
  });
  const refused = async () => ({ sent: false as const, code: "E_SENDER_NOT_VERIFIED" });
  const released = await dataAccess.decisions.releaseDecisions(chair, "ed-a", refused);
  assert.equal(released.failed, 1);
  assert.match(released.firstError ?? "", /could not be sent/);
  const state = () =>
    d1
      .prepare("SELECT notify_state AS s FROM decision WHERE abstract_id = 'a-2'")
      .first<{ s: string }>();
  assert.notEqual((await state())?.s, "in_app");
  await assert.rejects(dataAccess.decisions.notifyAuthor(chair, "a-2", refused), ValidationError);
  await dataAccess.decisions.notifyAuthor(chair, "a-2", async () => ({
    sent: true as const,
    messageId: null,
  }));
  assert.equal((await state())?.s, "emailed");
});

test("the printed book leaves out an abstract that is no longer accepted", async () => {
  await d1.prepare("UPDATE abstract SET status = 'accepted' WHERE id = 'a-0'").run();
  await dataAccess.books.generate(chair, "ed-a");
  const printed = async () =>
    JSON.stringify(await dataAccess.books.renderData(chair, "ed-a")).includes("Sample abstract");
  assert.equal(await printed(), true);
  await d1.prepare("UPDATE abstract SET status = 'withdrawn' WHERE id = 'a-0'").run();
  assert.equal(await printed(), false);
});

test("a chair reads the meeting's reviewers and nothing else of the roster; an author cannot", async () => {
  await d1
    .prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g-rev', 'u-reviewer', 'reviewer', 'ed-a', 'active', 1), ('g-chair', 'u-chair', 'chair', 'ed-a', 'active', 1)",
    )
    .run();
  const list = await dataAccess.roles.listReviewersForEdition(chair, "ed-a");
  assert.deepEqual(
    list.map((r) => r.userId),
    ["u-reviewer"],
  );
  await assert.rejects(dataAccess.roles.listReviewersForEdition(author, "ed-a"), ForbiddenError);
  await assert.rejects(dataAccess.roles.listForEdition(chair, "ed-a"), ForbiddenError);
});

test("only someone holding a reviewer grant for the meeting is assigned, and the abstract must belong to its page", async () => {
  await d1
    .prepare(
      "INSERT OR IGNORE INTO user (id, email, created_at, updated_at) VALUES ('u-nobody', 'nobody@example.com', 1, 1)",
    )
    .run();
  await assert.rejects(
    dataAccess.reviews.assignReviewer(chair, { abstractId: "a-2", reviewerId: "u-nobody" }),
    /not a reviewer for this meeting/,
  );
  await assert.rejects(
    dataAccess.reviews.assignReviewer(chair, {
      abstractId: "a-2",
      reviewerId: "u-nobody",
      editionId: "ed-b",
    }),
    NotFoundError,
  );
});

test("a revoked reviewer no longer sees the titles they were assigned", async () => {
  assert.ok((await dataAccess.reviews.listAssignedAll(reviewer)).length > 0);
  assert.deepEqual(await dataAccess.reviews.listAssignedAll(revoked), []);
});

test("a review is refused when a conflict was declared for that reviewer and abstract", async () => {
  await d1
    .prepare(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('as-late', 'ed-a', 'a-1', 'u-reviewer', 1, 1)",
    )
    .run();
  await d1
    .prepare(
      "INSERT INTO review_conflict (id, edition_id, abstract_id, reviewer_id, reason, declared_by_id, created_at) VALUES ('rc-late', 'ed-a', 'a-1', 'u-reviewer', 'colleague', 'u-reviewer', 1)",
    )
    .run();
  await assert.rejects(
    dataAccess.reviews.submit(reviewer, {
      assignmentId: "as-late",
      recommendation: "accept",
      scores: [],
    }),
    ConflictOfInterestError,
  );
});

test("a release that stopped part way is finished by the next run: released, not yet mailed, are mailed", async () => {
  await dataAccess.decisions.setDecision(chair, {
    abstractId: "a-1",
    outcome: "accept",
    presentationType: "poster",
  });
  const refused = async () => ({ sent: false as const, code: "E_DOWN" });
  const first = await dataAccess.decisions.releaseDecisions(chair, "ed-a", refused);
  assert.ok(first.released >= 1 && first.failed >= 1);
  const mailed: string[] = [];
  const ok = async (m: { title: string }) => {
    mailed.push(m.title);
    return { sent: true as const, messageId: null };
  };
  const second = await dataAccess.decisions.releaseDecisions(chair, "ed-a", ok);
  assert.equal(second.released, 0);
  assert.equal(second.failed, 0);
  assert.ok(mailed.length >= 1, "the released, unmailed author is mailed again");
});

test("the edit form gets back the state an author typed, from the institution list", async () => {
  await dataAccess.institutions.ensure(author, {
    name: "Texas A&M University",
    city: "College Station",
    region: "TX",
  });
  const regions = await dataAccess.institutions.regionsOf([
    "Texas A&M University",
    "texas a&m  university ",
    "Unlisted College",
  ]);
  assert.equal(regions.get("Texas A&M University"), "TX");
  assert.equal(regions.get("texas a&m  university "), "TX");
  assert.equal(regions.has("Unlisted College"), false);
});
test("an abstract withdrawn after the decision list was read is not released or mailed", async () => {
  await d1
    .prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('a-gone', 'ed-a', 'u-author', 'Withdrawn mid-release', 'submitted', 1, 1)",
    )
    .run();
  await dataAccess.decisions.setDecision(chair, {
    abstractId: "a-gone",
    outcome: "accept",
    presentationType: "oral",
  });
  const mailed: string[] = [];
  const send = async (m: { title: string }) => {
    mailed.push(m.title);
    return { sent: true as const, messageId: null };
  };
  const racing = withdrawingBefore(d1, /./, "a-gone");
  await racing.decisions.releaseDecisions(chair, "ed-a", send);
  assert.equal(await count("decision_release WHERE abstract_id = 'a-gone'"), 0);
  assert.ok(!mailed.includes("Withdrawn mid-release"));
  const row = await d1
    .prepare("SELECT status FROM abstract WHERE id = 'a-gone'")
    .first<{ status: string }>();
  assert.equal(row?.status, "withdrawn");
});

test("a reviewer reads the abstract's level and topic, and a withdrawn one cannot be opened by its link", async () => {
  await d1.batch([
    d1.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, level, category_id, created_at, updated_at) VALUES ('a-wd', 'ed-a', 'u-author', 'Later withdrawn', 'submitted', 'graduate', 'cat-a', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('as-wd', 'ed-a', 'a-wd', 'u-reviewer', 1, 1)",
    ),
  ]);
  const opened = await dataAccess.reviews.getAssignmentForReview(reviewer, "as-wd");
  assert.equal(opened.abstract.level, "graduate");
  assert.equal(opened.abstract.topic, "Sample topic");
  await d1.prepare("UPDATE abstract SET status = 'withdrawn' WHERE id = 'a-wd'").run();
  await assert.rejects(dataAccess.reviews.getAssignmentForReview(reviewer, "as-wd"), NotFoundError);
});

test("a mailer that throws fails that author's notice, names why, and the next run mails the author", async () => {
  await d1
    .prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('a-throw', 'ed-a', 'u-author', 'Mailer down', 'submitted', 1, 1)",
    )
    .run();
  await dataAccess.decisions.setDecision(chair, {
    abstractId: "a-throw",
    outcome: "accept",
    presentationType: "poster",
  });
  const down = async () => {
    throw new Error("the mailer is down");
  };
  const first = await dataAccess.decisions.releaseDecisions(chair, "ed-a", down);
  assert.ok(first.failed >= 1);
  assert.match(first.firstError ?? "", /the mailer is down/);
  // The decision itself was released: only the notice failed.
  assert.equal(await count("decision_release WHERE abstract_id = 'a-throw'"), 1);
  const mailed: string[] = [];
  const second = await dataAccess.decisions.releaseDecisions(chair, "ed-a", async (m) => {
    mailed.push(m.title);
    return { sent: true as const, messageId: null };
  });
  assert.equal(second.failed, 0);
  assert.ok(mailed.includes("Mailer down"));
});
