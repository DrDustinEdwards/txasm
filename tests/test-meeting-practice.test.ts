import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError, can, getActor, givesRoles } from "../app/lib/data-access";
import { openTestData } from "./d1";

// A test meeting's chair sets it up and gives its roles, to try everything; the same grant on a real meeting does not.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let chair: Actor;
let practice: string;
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const env = { DB: undefined as unknown, ADMIN_EMAIL: "admin@example.com" } as unknown as Env;

before(async () => {
  ({ mf, da } = await openTestData());
  const db = await mf.getD1Database("DB");
  (env as unknown as { DB: unknown }).DB = db;
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 1, 1), ('u-org', 'org@school.test', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-fall', 'fall-2026', 'Earlier meeting', 'fall', 2026, 'complete', 1, 1), ('ed-real', 'spring-2027', 'Sample meeting', 'spring', 2027, 'registration_open', 2, 2)",
    ),
    db.prepare(
      "INSERT INTO abstract_category (id, edition_id, name, sort_order, created_at) VALUES ('t1', 'ed-fall', 'Virology', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO rubric_criterion (id, edition_id, label, scale_min, scale_max, weight, sort_order, active, created_at) VALUES ('c1', 'ed-fall', 'Clarity', 1, 5, 1, 1, 1, 1)",
    ),
  ]);
  practice = (await da.testMeetings.create(admin)).id;
  for (const editionId of [practice, "ed-real"]) {
    await da.roles.grant(admin, { editionId, email: "org@school.test", role: "chair" });
  }
  chair = await getActor(env, { id: "u-org", email: "org@school.test" });
});
after(() => mf.dispose());

test("a new test meeting takes topics and rubric from the latest meeting that has them", async () => {
  const topics = await da.abstractCategories.listForEdition(admin, practice);
  assert.deepEqual(
    topics.map((topic) => topic.name),
    ["Virology"],
  );
  const copied = await (
    await mf.getD1Database("DB")
  )
    .prepare("SELECT label FROM rubric_criterion WHERE edition_id = ?")
    .bind(practice)
    .all();
  assert.deepEqual(
    copied.results.map((row) => row.label),
    ["Clarity"],
  );
});

test("a chair sets up the test meeting and gives its roles", async () => {
  assert.equal(can(chair, "meetings", practice), true);
  assert.equal(can(chair, "registrations", practice), true);
  assert.equal(can(chair, "people", practice), false);
  await da.editions.update(chair, practice, { status: "review" });
  await da.abstractCategories.create(chair, { editionId: practice, name: "Mycology" });
  await da.roles.grant(chair, { editionId: practice, email: "org@school.test", role: "reviewer" });
  await assert.rejects(da.testMeetings.remove(chair, practice), ForbiddenError);
  assert.ok(
    await da.testMeetings.tokenFor(chair, practice),
    "the chair reads the link to invite testers",
  );
  await assert.rejects(da.testMeetings.tokenFor(chair, "ed-fall"), ForbiddenError);
  await assert.rejects(da.testMeetings.renewToken(chair, practice), ForbiddenError);
  await assert.rejects(da.testMeetings.mark(chair, practice), ForbiddenError);
});

test("the same chair gains nothing in a meeting they do not chair", async () => {
  assert.equal(can(chair, "meetings"), false);
  assert.equal(can(chair, "meetings", "ed-fall"), false);
  assert.equal(givesRoles(chair, "ed-fall"), false);
  await assert.rejects(da.editions.update(chair, "ed-fall", { status: "review" }), ForbiddenError);
  await assert.rejects(
    da.abstractCategories.create(chair, { editionId: "ed-fall", name: "Mycology" }),
    ForbiddenError,
  );
  await assert.rejects(
    da.roles.grant(chair, { editionId: "ed-fall", email: "org@school.test", role: "judge" }),
    ForbiddenError,
  );
});
