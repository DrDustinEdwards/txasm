import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { deadlinePassed, formatDeadline } from "../app/lib/format";
import { submissionWindow } from "../app/lib/data-access/abstract-rules";
import { registrationWindow } from "../app/lib/data-access/registrations";
import { priceNow } from "../app/lib/data-access/registration-pricing";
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

test("a deadline typed to the minute holds through that minute, everywhere it is compared", () => {
  const at = Date.UTC(2027, 2, 2, 5, 59); // 11:59 PM Central, March 1
  assert.equal(deadlinePassed(new Date(at), at + 30_000), false);
  assert.equal(deadlinePassed(new Date(at), at + 59_999), false);
  assert.equal(deadlinePassed(new Date(at), at + 60_000), true);

  const submission = {
    status: "submission_open",
    submissionOpensAt: null,
    submissionDeadline: new Date(at),
  } as const;
  assert.equal(submissionWindow(submission, at + 30_000), "open");
  assert.equal(submissionWindow(submission, at + 60_000), "closed");

  const registration = {
    status: "registration_open",
    registrationOpensAt: null,
    registrationClosesAt: new Date(at),
  } as never;
  assert.equal(registrationWindow(registration, at + 30_000), "open");
  assert.equal(registrationWindow(registration, at + 60_000), "closed");

  // The early price ends with its minute too.
  const fee = { amountCents: 6000, earlyAmountCents: 4500, earlyUntil: new Date(at) };
  assert.equal(priceNow(fee, at + 30_000), 4500);
  assert.equal(priceNow(fee, at + 60_000), 6000);
});
