import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError, ValidationError } from "../app/lib/data-access";
import { csvFile } from "../app/lib/csv.server";
import { openTestData } from "./d1";

// Chair tools: the abstracts spreadsheet rows, one reviewer on many abstracts, many accepts at once.
// A scenario: the cases run in order on one database, each starting from what the cases before it left, so run the
// file whole (a single case run alone with --test-name-pattern or .only starts from an empty meeting).
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed" }] } as Actor;
const stranger: Actor = { userId: "u-sub", grants: [] } as Actor;

before(async () => {
  ({ mf, da } = await openTestData());
  const db = await mf.getD1Database("DB");
  const abstractSql = (id: string, title: string, status = "submitted") =>
    db.prepare(
      `INSERT INTO abstract (id, edition_id, submitter_id, title, status, submitted_at, created_at, updated_at) VALUES ('${id}', 'ed', 'u-sub', '${title}', '${status}', 1, 1, 1)`,
    );
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-chair', 'chair@example.com', 1, 1), ('u-sub', 'sub@example.com', 1, 1), ('u-rev', 'rev@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed', 'spring-2027', 'Sample meeting', 'spring', 2027, 'registration_open', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g1', 'u-rev', 'reviewer', 'ed', 'active', 1)",
    ),
    abstractSql("a1", "A <em>Vibrio</em> study"),
    abstractSql("a2", "Second"),
    abstractSql("a3", "Third"),
    db.prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, created_at) VALUES ('au1', 'a1', 'Zed', 'Quill', 0, 1, 1), ('au2', 'a1', 'Amy', 'Roe', 1, 0, 1)",
    ),
    db.prepare(
      "INSERT INTO affiliation (id, abstract_id, ordinal, institution, city) VALUES ('af1', 'a1', 1, 'Rice University', 'Houston')",
    ),
    // The reviewer is an author of a3, so a3 must be skipped.
    db.prepare(
      "INSERT INTO author (id, abstract_id, user_id, first_name, last_name, ordinal, created_at) VALUES ('au3', 'a3', 'u-rev', 'Rev', 'Iewer', 0, 1)",
    ),
  ]);
});

after(() => mf.dispose());

test("the export rows carry authors, affiliations, submitter and decision, and only a chair reads them", async () => {
  await da.decisions.setDecision(chair, {
    abstractId: "a1",
    outcome: "accept",
    presentationType: "poster",
  });
  const rows = await da.chairTools.listForExport(chair, "ed");
  const first = rows.find((r) => r.title.includes("Vibrio"));
  assert.deepEqual(first?.authors, ["Zed Quill", "Amy Roe"]);
  assert.deepEqual(first?.presenting, ["Zed Quill"]);
  assert.deepEqual(first?.affiliations, ["Rice University, Houston"]);
  assert.equal(first?.submitterEmail, "sub@example.com");
  assert.equal(first?.outcome, "accept");
  await assert.rejects(da.chairTools.listForExport(stranger, "ed"), ForbiddenError);
});

test("a spreadsheet cell is quoted and a formula is disarmed", async () => {
  const text = await csvFile("x.csv", [["Note"], ['say "hi"'], ["=SUM(A1)"]]).text();
  assert.equal(text, `Note\r\n"say ""hi"""\r\n'=SUM(A1)\r\n`);
});

test("bulk assign goes through the conflict rules and reports what it skipped", async () => {
  // A pair another chair assigns in the same moment (a trigger stands in for them) is not counted as this click's.
  const d1 = await mf.getD1Database("DB");
  await d1.exec(
    "CREATE TRIGGER assigned_meanwhile BEFORE INSERT ON review_assignment WHEN NEW.abstract_id = 'a1' BEGIN INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('raced', NEW.edition_id, NEW.abstract_id, NEW.reviewer_id, 1, 1); END",
  );
  const result = await da.chairTools.assignMany(chair, {
    editionId: "ed",
    abstractIds: ["a1", "a2", "a3", "missing"],
    reviewerId: "u-rev",
  });
  await d1.exec("DROP TRIGGER assigned_meanwhile");
  assert.equal(result.assigned, 1);
  assert.deepEqual(result.skipped.map((s) => s.abstractId).sort(), ["a3", "missing"]);
  assert.match(result.skipped.find((s) => s.abstractId === "a3")?.reason ?? "", /Conflict/);

  const again = await da.chairTools.assignMany(chair, {
    editionId: "ed",
    abstractIds: ["a1"],
    reviewerId: "u-rev",
  });
  assert.equal(again.assigned, 0);
  // An abstract of another meeting is not found, whatever that meeting holds for this reviewer.
  const db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-b', 'fall-2027', 'Other meeting', 'fall', 2027, 'registration_open', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, submitted_at, created_at, updated_at) VALUES ('b1', 'ed-b', 'u-sub', 'Elsewhere', 'submitted', 1, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('ra-b', 'ed-b', 'b1', 'u-rev', 1, 1)",
    ),
  ]);
  const elsewhere = await da.chairTools.assignMany(chair, {
    editionId: "ed",
    abstractIds: ["b1", "missing"],
    reviewerId: "u-rev",
  });
  const [theirs, none] = elsewhere.skipped.map((s) => s.reason);
  assert.equal(theirs, none);
  await assert.rejects(
    da.chairTools.assignMany(stranger, {
      editionId: "ed",
      abstractIds: ["a2"],
      reviewerId: "u-rev",
    }),
    ForbiddenError,
  );
});

test("bulk accept stages only undecided abstracts", async () => {
  const result = await da.chairTools.acceptMany(chair, {
    editionId: "ed",
    abstractIds: ["a1", "a2", "a3"],
    presentationType: "oral",
  });
  assert.equal(result.decided, 2);
  assert.deepEqual(
    result.skipped.map((s) => s.abstractId),
    ["a1"],
  );
  const a1 = await da.decisions.getForAbstract(chair, "a1");
  assert.equal(a1?.presentationType, "poster");
  await assert.rejects(
    da.chairTools.acceptMany(stranger, {
      editionId: "ed",
      abstractIds: ["a2"],
      presentationType: "oral",
    }),
    ForbiddenError,
  );
});

test("a reviewer on an abstract moves it to under review, in bulk and one at a time", async () => {
  const db = await mf.getD1Database("DB");
  const status = async (id: string) =>
    (
      await db
        .prepare("SELECT status FROM abstract WHERE id = ?")
        .bind(id)
        .first<{ status: string }>()
    )?.status;
  // The bulk assign above put a1 and a2 under review; a3 was skipped and stays submitted.
  assert.equal(await status("a1"), "under_review");
  assert.equal(await status("a2"), "under_review");
  assert.equal(await status("a3"), "submitted");
  await db
    .prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-rev2', 'rev2@example.com', 1, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g2', 'u-rev2', 'reviewer', 'ed', 'active', 1)",
    )
    .run();
  await da.reviews.assignReviewer(chair, { abstractId: "a3", reviewerId: "u-rev2" });
  assert.equal(await status("a3"), "under_review");
});

test("a withdrawn talk leaves the public program and is flagged to the chair until its slot is dealt with", async () => {
  const db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, submitted_at, created_at, updated_at) VALUES ('a9', 'ed', 'u-sub', 'Scheduled', 'accepted', 1, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO program_session (id, edition_id, title, sort_order, created_at, updated_at) VALUES ('s1', 'ed', 'Talks', 0, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO program_item (id, session_id, abstract_id, kind, sort_order, created_at, updated_at) VALUES ('pi1', 's1', 'a9', 'talk', 0, 1, 1)",
    ),
  ]);
  await da.abstracts.withdraw({ userId: "u-sub", grants: [] } as Actor, "a9");
  const [session] = await da.programSessions.listForEdition(chair, "ed");
  assert.equal(session.items[0].hidden, true);
  assert.ok(!JSON.stringify(await da.programSessions.getPublicProgram("ed")).includes("Scheduled"));
  const freed = async () =>
    (await da.attention.home(chair)).meetings.find((m) => m.editionId === "ed")?.freedSlots ?? 0;
  assert.equal(await freed(), 1);
  await da.programItems.remove(chair, session.items[0].id);
  assert.equal(await freed(), 0);
});

test("an author cannot withdraw an abstract printed in a published book; a chair can", async () => {
  const db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, submitted_at, created_at, updated_at) VALUES ('a-pub', 'ed', 'u-sub', 'Printed', 'accepted', 1, 1, 1), ('a-draftbook', 'ed', 'u-sub', 'Not yet printed', 'accepted', 1, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO abstract_book (id, edition_id, status, created_at, updated_at) VALUES ('bk', 'ed', 'published', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO book_section (id, book_id, title, sort_order, created_at, updated_at) VALUES ('bs', 'bk', 'Posters', 0, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO book_entry (id, book_id, section_id, abstract_id, sort_order, created_at, updated_at) VALUES ('be', 'bk', 'bs', 'a-pub', 0, 1, 1)",
    ),
  ]);
  await assert.rejects(
    da.abstracts.withdraw(stranger, "a-pub"),
    (error) => error instanceof ValidationError && /published abstract book/.test(error.message),
  );
  assert.equal((await da.abstracts.get(chair, "a-pub")).status, "accepted");
  // An abstract the book does not hold is the author's to withdraw, and a chair may withdraw the printed one.
  await da.abstracts.withdraw(stranger, "a-draftbook");
  await da.abstracts.withdraw(chair, "a-pub");
  assert.equal((await da.abstracts.get(chair, "a-pub")).status, "withdrawn");
});
