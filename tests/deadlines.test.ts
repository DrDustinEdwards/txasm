import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { formatDeadline } from "../app/lib/format";
import { openTestData } from "./d1";

let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const reviewer: Actor = {
  userId: "u-rev",
  grants: [{ role: "reviewer", editionId: "ed-d" }],
} as Actor;

before(async () => {
  ({ mf, da } = await openTestData());
  const db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-rev', 'rev@example.com', 1, 1), ('u-au', 'au@example.com', 1, 1)",
    ),
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, review_deadline, created_at, updated_at) VALUES ('ed-d', 'spring-2027', 'Sample meeting', 'spring', 2027, 'review', ?, 1, 1)",
      )
      .bind(Date.UTC(2027, 2, 2, 5, 59)),
    db.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('a-d', 'ed-d', 'u-au', 'Sample abstract', 'submitted', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('as-d', 'ed-d', 'a-d', 'u-rev', 1, 1)",
    ),
  ]);
});

after(async () => {
  await mf.dispose();
});

test("a deadline shows the month, the time and the zone", () => {
  assert.equal(
    formatDeadline(new Date(Date.UTC(2027, 2, 2, 5, 59))),
    "March 1, 2027, 11:59 PM CST",
  );
  assert.equal(formatDeadline(new Date(Date.UTC(2027, 6, 2, 4, 59))), "July 1, 2027, 11:59 PM CDT");
});

test("an assignment with no date of its own carries the meeting's review deadline", async () => {
  const [row] = await da.reviews.listAssignedAll(reviewer);
  assert.equal(row?.dueAt, null);
  assert.equal(row?.reviewDeadline?.getTime(), Date.UTC(2027, 2, 2, 5, 59));
});
