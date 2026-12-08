import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError } from "../app/lib/data-access";
import { csvFile } from "../app/lib/csv.server";
import { openTestData } from "./d1";

// Chair tools: the abstracts spreadsheet rows, one reviewer on many abstracts, many accepts at once.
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
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed', 'spring-2027', 'Sample meeting', 'spring', 2027, 'open', 1, 1)",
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
  const result = await da.chairTools.assignMany(chair, {
    editionId: "ed",
    abstractIds: ["a1", "a2", "a3", "missing"],
    reviewerId: "u-rev",
  });
  assert.equal(result.assigned, 2);
  assert.deepEqual(result.skipped.map((s) => s.abstractId).sort(), ["a3", "missing"]);
  assert.match(result.skipped.find((s) => s.abstractId === "a3")?.reason ?? "", /Conflict/);

  const again = await da.chairTools.assignMany(chair, {
    editionId: "ed",
    abstractIds: ["a1"],
    reviewerId: "u-rev",
  });
  assert.equal(again.assigned, 0);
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
