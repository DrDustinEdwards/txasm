import { test } from "node:test";
import assert from "node:assert/strict";
import { asRouteContext, db, request, setUpRouteHarness, workerEnv } from "./route-harness";

// A test meeting is in no listing, feed or record (docs/test-meeting.md). One test meeting at a public stage holds an
// accepted abstract, a paid registration, an award, a person and a role; each surface is read and must not show it.
setUpRouteHarness();

const NAME = "Rehearsal Hall Meeting";
const admin = { userId: "admin", grants: [{ role: "admin", editionId: null }] } as never;
let id = "";

async function seed() {
  if (id) return;
  const { getDataAccess } = await import("../app/lib/data-access");
  const da = getDataAccess(workerEnv as unknown as Env);
  const row = await da.testMeetings.create(admin);
  id = row.id;
  const reader = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!.id;
  await db.batch([
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-test', 'Rehearsal Person', 1, 1)",
    ),
    db
      .prepare(
        "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('ab-test', ?, ?, 'Rehearsal abstract', 'accepted', 1, 1)",
      )
      .bind(id, reader),
    db.prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, ordinal, person_id, is_presenting, created_at) VALUES ('au-test', 'ab-test', 'Rehearsal', 'Person', 1, 'p-test', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO award (id, slug, name, created_at, updated_at) VALUES ('aw-t', 'honor-prize', 'Honor Prize', 1, 1)",
    ),
    db
      .prepare(
        "INSERT INTO award_recipient (id, award_id, edition_id, year, person_name, person_id, created_at, updated_at) VALUES ('ar-t', 'aw-t', ?, '2200', 'Rehearsal Person', 'p-test', 1, 1)",
      )
      .bind(id),
    db
      .prepare(
        "INSERT INTO meeting_role (id, edition_id, role, name, person_id, created_at, updated_at) VALUES ('mr-t', ?, 'organizer', 'Rehearsal Person', 'p-test', 1, 1)",
      )
      .bind(id),
    db
      .prepare(
        "INSERT INTO document (id, category, status, source, gen_status, title, year, season, edition_id, slug, r2_key, created_at, updated_at) VALUES ('doc-t', 'program', 'published', 'generated', 'ready', 'Rehearsal Program', 2200, 'fall', ?, 'test-fall-2200-program', 'generated/t.pdf', 1, 1)",
      )
      .bind(id),
  ]);
  const fee = (await db
    .prepare("SELECT id FROM registration_category WHERE edition_id = ? LIMIT 1")
    .bind(id)
    .first<{ id: string }>())!.id;
  await da.registrations.register({ userId: reader, grants: [] } as never, id, {
    categoryId: fee,
    firstName: "Rehearsal",
    lastName: "Registrant",
    email: "rehearsal@example.com",
    institution: "Example University",
    photoOk: true,
  });
  await db
    .prepare("UPDATE registration SET payment_status = 'paid' WHERE edition_id = ?")
    .bind(id)
    .run();
  await db
    .prepare(
      "UPDATE edition SET name = ?, status = 'complete', abstracts_public_at = 1 WHERE id = ?",
    )
    .bind(NAME, id)
    .run();
  await da.memberships.rebuild(admin);
}

const ctx = (path = "/") =>
  ({ request: request(path), context: asRouteContext(), params: {} }) as never;
const shows = (value: unknown) =>
  /Rehearsal|test-(fall|spring)-/.test(typeof value === "string" ? value : JSON.stringify(value));

test("a test meeting is in no public listing", async () => {
  await seed();
  const { getDataAccess } = await import("../app/lib/data-access");
  const da = getDataAccess(workerEnv as unknown as Env);
  assert.equal(shows(await da.editions.listPublic()), false);
  assert.equal(shows(await da.editions.listUpcoming()), false);
  assert.equal(shows(await da.programSessions.listSlugsWithProgram()), false);
  assert.equal(shows(await da.documents.listMeetingDocuments()), false);
  assert.equal(shows(await da.documents.listByCategory("program")), false);
  assert.equal(shows(await da.documents.listRecent(["program"], 50)), false);
  assert.equal(await da.documents.getBySlug("test-fall-2200-program"), null);
  assert.equal(shows(await da.publicAbstracts.search("Rehearsal")), false);
  assert.equal(await da.editions.countDatesPassed(new Date(0), new Date()), 0);
  // The real meeting is still listed: the rule hides the test meeting and nothing else.
  assert.ok(
    (await da.editions.listPublic()).length + (await da.editions.listUpcoming()).length > 0,
  );
});

test("a test meeting is in no page, feed, sitemap or llms.txt", async () => {
  await seed();
  // The home page's next meeting is da.editions.listUpcoming, asserted above; its module needs the bundler's JSX.
  const loaders = [
    "sitemap",
    "llms",
    "rss",
    "meetings",
    "registration",
    "trail",
    "awards",
    "awardees",
    "abstracts",
  ] as const;
  for (const name of loaders) {
    const { loader } = await import(`../app/routes/${name}`);
    const out = await (loader as (a: never) => Promise<unknown>)(ctx(`/${name}`));
    const text = out instanceof Response ? await out.text() : out;
    assert.equal(shows(text), false, `${name} shows the test meeting`);
  }
  const { loader } = await import("../app/routes/awards.$slug");
  const award = await (loader as (a: never) => Promise<unknown>)({
    request: request("/awards/honor-prize"),
    context: asRouteContext(),
    params: { slug: "honor-prize" },
  } as never);
  assert.equal(shows(JSON.stringify(award)), false);
});

test("nothing in a test meeting counts toward a person, a membership, an award or a service record", async () => {
  await seed();
  const { getDataAccess } = await import("../app/lib/data-access");
  const da = getDataAccess(workerEnv as unknown as Env);
  const person = await da.people.get(admin, "p-test");
  assert.equal(shows(JSON.stringify(person).replace(/Rehearsal Person/g, "")), false);
  assert.equal(
    shows(JSON.stringify(await da.memberships.list(admin)).replace(/Rehearsal Person/g, "")),
    false,
  );
  const awards = await da.awards.listWithStats();
  assert.equal(awards.find((a) => a.slug === "honor-prize")?.recipientCount ?? 0, 0);
  assert.deepEqual((await da.awards.getBySlug("honor-prize")).years, []);
  // The admin's list keeps it, marked, so it can be opened and removed.
  assert.deepEqual(
    (await da.awardRecipients.listForAward("aw-t")).map((r) => [r.id, r.isTest]),
    [["ar-t", true]],
  );
  assert.equal(
    JSON.stringify(await da.awardRecipients.search("Rehearsal")).includes("p-test"),
    false,
  );
  // A paid registration in a test meeting makes no membership row.
  const members = await db
    .prepare("SELECT count(*) AS n FROM membership WHERE edition_id = ?")
    .bind(id)
    .first<{ n: number }>();
  assert.equal(members?.n, 0);
  // The nightly people-links job links nobody to the test meeting's author or award.
  await db.prepare("UPDATE author SET person_id = NULL WHERE id = 'au-test'").run();
  await db
    .prepare(
      "INSERT INTO person (id, display_name, family_name, created_at, updated_at) VALUES ('p-same', 'Rehearsal Person', 'Person', 1, 1)",
    )
    .run();
  await da.people.linkEverythingNow();
  const row = await db
    .prepare("SELECT person_id FROM author WHERE id = 'au-test'")
    .first<{ person_id: string | null }>();
  assert.equal(row?.person_id, null);
  const link = await db
    .prepare("SELECT abstract_id FROM award_recipient WHERE id = 'ar-t'")
    .first<{ abstract_id: string | null }>();
  assert.equal(link?.abstract_id, null);
});

test("the Home page's attention figures leave out a test meeting", async () => {
  await seed();
  const { getDataAccess } = await import("../app/lib/data-access");
  const da = getDataAccess(workerEnv as unknown as Env);
  // The test meeting is still being run (open), so only the filter keeps it off the Home page.
  await db.prepare("UPDATE edition SET status = 'registration_open' WHERE id = ?").bind(id).run();
  try {
    const home = await da.attention.home(admin);
    assert.equal(
      home.meetings.some((row) => row.editionId === id),
      false,
    );
    assert.equal(JSON.stringify(home).includes("Rehearsal"), false);
  } finally {
    await db.prepare("UPDATE edition SET status = 'complete' WHERE id = ?").bind(id).run();
  }
});

test("what a real meeting holds still counts", async () => {
  await seed();
  const { getDataAccess } = await import("../app/lib/data-access");
  const da = getDataAccess(workerEnv as unknown as Env);
  const members = await da.memberships.list(admin);
  assert.ok(members.length > 0, "the real meeting's paid registration is a member");
});
