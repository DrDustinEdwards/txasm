import { test } from "node:test";
import assert from "node:assert/strict";
import { asRouteContext, db, request, setUpRouteHarness, workerEnv } from "./route-harness";
import { countingLimiter } from "./rate-limiter";

// The admin API txasm Admin calls: closed without its own secret, refused without its bearer, never opened by
// Capsid's OPERATOR_TOKEN, and acting as the main admin so the data layer's own checks run.
setUpRouteHarness();

const TOKEN = "admin-api-test-token-0123456789-abcdefghij";
const call = async (tool: string, args: object = {}, bearer: string | null = TOKEN) => {
  const { action } = await import("../app/routes/api.admin");
  const response = (await action({
    request: request("/api/admin", undefined, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify({ tool, args }),
    }),
    params: {},
    context: asRouteContext(),
  } as never)) as Response;
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
};

test("the admin API is closed without its secret and refuses any other bearer", async () => {
  workerEnv.RATE_LIMITER = countingLimiter().limiter;
  workerEnv.OPERATOR_TOKEN = "capsid-operator-token-0123456789-abcdefghij";
  delete workerEnv.ADMIN_OPERATOR_TOKEN;
  assert.equal((await call("list_meetings")).status, 503, "no secret: closed");
  workerEnv.ADMIN_OPERATOR_TOKEN = TOKEN;
  assert.equal((await call("list_meetings", {}, null)).status, 401);
  assert.equal(
    (await call("list_meetings", {}, workerEnv.OPERATOR_TOKEN as string)).status,
    401,
    "Capsid's operator token does not open it",
  );
  const unknown = await call("drop_tables");
  assert.equal(unknown.status, 400);
  assert.match(String(unknown.body.error), /Unknown tool/);
});

test("the tools act as the main admin and say a bad argument plainly", async () => {
  workerEnv.RATE_LIMITER = countingLimiter().limiter;
  workerEnv.ADMIN_OPERATOR_TOKEN = TOKEN;
  const meetings = await call("list_meetings");
  assert.equal(meetings.status, 200);
  assert.ok((meetings.body.data as Array<{ slug: string }>).some((m) => m.slug === "csv-2027"));

  const meeting = await call("read_meeting", { meeting: "csv-2027" });
  assert.equal(meeting.status, 200);
  assert.equal((meeting.body.data as { status: string }).status, "registration_open");
  assert.equal((await call("read_meeting", { meeting: "no-such" })).status, 400);
  assert.equal((await call("read_meeting", {})).status, 400);

  const next = await call("whats_next");
  assert.equal(next.status, 200);
  assert.ok(
    "unlinkedNames" in (next.body.data as object) && "memberList" in (next.body.data as object),
  );

  const preview = await call("load_member_list", { dry_run: true });
  assert.equal(preview.status, 200);
  assert.equal((await call("load_member_list", { dry_run: "yes" })).status, 400);

  const times = await call("email_presenter_times", {
    meeting: "csv-2027",
    dry_run: true,
  });
  assert.deepEqual(times.body.data, {
    meeting: "CSV meeting",
    abstractsOnProgram: 0,
    presenters: 0,
    wouldEmail: 0,
    emailedInLast12Hours: 0,
    leftForAnotherRun: 0,
  });
  assert.equal(
    (await call("add_school", { person_id: "p", institution: "Rice", current: "true" })).body.error,
    "current is true or false.",
  );
});

test("the presenter-times preview counts who one run would mail", async () => {
  workerEnv.RATE_LIMITER = countingLimiter().limiter;
  const run = (sql: string) => db.prepare(sql).run();
  await run("UPDATE edition SET status = 'scheduled' WHERE id = 'ed-csv'");
  await run(
    "INSERT INTO program_session (id, edition_id, title, starts_at, ends_at, created_at, updated_at) VALUES ('ps', 'ed-csv', 'Talks', 1900000000000, 1900003600000, 1, 1)",
  );
  await run(
    "INSERT INTO program_item (id, session_id, kind, abstract_id, created_at, updated_at) VALUES ('pi', 'ps', 'talk', 'a-f', 1, 1)",
  );
  for (let i = 0; i < 43; i += 1) {
    await run(
      `INSERT INTO author (id, abstract_id, first_name, last_name, email, is_presenting, ordinal, created_at) VALUES ('au-${i}', 'a-f', 'P', 'N${i}', 'p${i}@example.com', 1, ${i}, 1)`,
    );
  }
  await run(
    `INSERT INTO sent_email (id, edition_id, kind, to_email, subject, outcome, created_at) VALUES ('se', 'ed-csv', 'presenter_times', 'p0@example.com', 'S', 'sent', ${Date.now()})`,
  );
  const preview = await call("email_presenter_times", { meeting: "csv-2027", dry_run: true });
  assert.deepEqual(preview.body.data, {
    meeting: "CSV meeting",
    abstractsOnProgram: 1,
    presenters: 43,
    wouldEmail: 40,
    emailedInLast12Hours: 1,
    leftForAnotherRun: 2,
  });
});

test("add_school and merge_people name what they would do, then do it", async () => {
  workerEnv.RATE_LIMITER = countingLimiter().limiter;
  workerEnv.ADMIN_OPERATOR_TOKEN = TOKEN;
  const person = (id: string, name: string) =>
    db
      .prepare("INSERT INTO person (id, display_name, created_at, updated_at) VALUES (?, ?, 0, 0)")
      .bind(id, name)
      .run();
  await person("p-keep", "Test Keeper");
  await person("p-dupe", "Keeper Test");

  const preview = await call("add_school", {
    person_id: "p-keep",
    institution: "Rice University",
    first_year: 2020,
    dry_run: true,
  });
  assert.deepEqual((preview.body.data as { to: object }).to, {
    id: "p-keep",
    name: "Test Keeper",
  });
  assert.equal(
    (
      await call("add_school", {
        person_id: "p-keep",
        institution: "Rice University",
      })
    ).status,
    200,
  );
  const again = await call("add_school", {
    person_id: "p-keep",
    institution: "Rice University",
  });
  assert.equal(again.status, 400, "the same school twice is refused plainly");
  assert.equal(
    (
      await call("add_school", {
        person_id: "p-keep",
        institution: "X",
        first_year: 20,
      })
    ).status,
    400,
  );

  const merge = await call("merge_people", {
    winner_id: "p-keep",
    loser_id: "p-dupe",
    dry_run: true,
  });
  assert.deepEqual((merge.body.data as { wouldMerge: object }).wouldMerge, {
    id: "p-dupe",
    name: "Keeper Test",
  });
  assert.equal(
    (await call("merge_people", { winner_id: "p-keep", loser_id: "p-dupe" })).status,
    200,
  );
  const merged = await db
    .prepare("SELECT merged_into_id AS m FROM person WHERE id = 'p-dupe'")
    .first<{ m: string }>();
  assert.equal(merged?.m, "p-keep");
});

test("a school added as where they are now becomes the one on the record, and lists show the others", async () => {
  workerEnv.RATE_LIMITER = countingLimiter().limiter;
  workerEnv.ADMIN_OPERATOR_TOKEN = TOKEN;
  await db
    .prepare(
      "INSERT INTO person (id, display_name, family_name, institution, created_at, updated_at) VALUES ('p-mover', 'Mira Zephyrwood', 'Zephyrwood', 'Old College of Medicine', 0, 0)",
    )
    .run();
  const added = await call("add_school", {
    person_id: "p-mover",
    institution: "New Methodist Hospital",
    current: true,
  });
  assert.equal(added.status, 200);
  const found = await call("find_people", { query: "Zephyrwood" });
  assert.deepEqual(found.body.data, [
    {
      id: "p-mover",
      name: "Mira Zephyrwood",
      institution: "New Methodist Hospital",
      otherSchools: ["Old College of Medicine"],
    },
  ]);
  // A school already on the list can be promoted: the main one swaps places with it.
  await call("add_school", {
    person_id: "p-mover",
    institution: "Old College of Medicine",
  });
  const again = await call("add_school", {
    person_id: "p-mover",
    institution: "Old College of Medicine",
    current: true,
  });
  assert.equal(again.status, 200);
  const swapped = await call("find_people", { query: "Zephyrwood" });
  assert.deepEqual(
    (
      swapped.body.data as Array<{
        institution: string;
        otherSchools: string[];
      }>
    )[0],
    {
      id: "p-mover",
      name: "Mira Zephyrwood",
      institution: "Old College of Medicine",
      otherSchools: ["New Methodist Hospital"],
    },
  );
  const bad = await call("add_school", {
    person_id: "p-mover",
    institution: "Third University",
    current: true,
    last_year: 2020,
  });
  assert.equal(bad.status, 400);
});

test("with no admin account on file, nothing runs", async () => {
  workerEnv.RATE_LIMITER = countingLimiter().limiter;
  workerEnv.ADMIN_OPERATOR_TOKEN = TOKEN;
  const email = workerEnv.ADMIN_EMAIL;
  workerEnv.ADMIN_EMAIL = "nobody-signed-in@example.com";
  try {
    const refused = await call("list_meetings");
    assert.equal(refused.status, 400);
    assert.match(String(refused.body.error), /not signed in/);
  } finally {
    workerEnv.ADMIN_EMAIL = email;
  }
  assert.ok(await db.prepare("SELECT 1 FROM user WHERE email = 'admin@example.com'").first());
});

test("set_officer_school fills only officer lines with no school", async () => {
  workerEnv.RATE_LIMITER = countingLimiter().limiter;
  workerEnv.ADMIN_OPERATOR_TOKEN = TOKEN;
  await db
    .prepare(
      "INSERT INTO branch_officer (id, section, role, name, affiliation, sort_order, created_at, updated_at) VALUES ('o-bare', 'past', 'Treasurer', 'Quill Marrowby', NULL, 0, 0, 0), ('o-full', 'past', 'Secretary', 'Quill Marrowby', 'Other College', 1, 0, 0)",
    )
    .run();
  const preview = await call("set_officer_school", {
    name: "Quill Marrowby",
    institution: "Marrow State University",
    dry_run: true,
  });
  assert.equal((preview.body.data as { lines: unknown[] }).lines.length, 1);
  assert.equal(
    (
      await call("set_officer_school", {
        name: "Quill Marrowby",
        institution: "Marrow State University",
      })
    ).status,
    200,
  );
  const rows = await db
    .prepare("SELECT id, affiliation FROM branch_officer WHERE name = 'Quill Marrowby' ORDER BY id")
    .all<{ id: string; affiliation: string }>();
  assert.deepEqual(rows.results, [
    { id: "o-bare", affiliation: "Marrow State University" },
    { id: "o-full", affiliation: "Other College" },
  ]);
  assert.equal(
    (
      await call("set_officer_school", {
        name: "Quill Marrowby",
        institution: "Marrow State University",
      })
    ).status,
    400,
  );
});

test("a tool that really changes something purges the stored pages, and a preview or a refusal does not", async () => {
  workerEnv.RATE_LIMITER = countingLimiter().limiter;
  workerEnv.ADMIN_OPERATOR_TOKEN = TOKEN;
  const { adminApiResponse } = await import("../app/lib/admin-api.server");
  const reasons: string[] = [];
  const run = async (tool: string, args: object) => {
    const response = await adminApiResponse(
      request("/api/admin", undefined, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({ tool, args }),
      }),
      workerEnv as never,
      async (why) => reasons.push(why) > 0,
    );
    return (await response.json()) as { data?: Record<string, unknown> };
  };
  await run("load_member_list", { dry_run: true });
  await run("refresh_cache", { dry_run: true });
  await run("set_officer_school", {
    name: "Nobody Listed",
    institution: "Nowhere",
    dry_run: false,
  });
  assert.deepEqual(reasons, [], "a preview or a refused write drops nothing");
  // A write's answer says the purge went through.
  assert.equal((await run("load_member_list", { dry_run: false })).data?.purged, true);
  const purged = await run("refresh_cache", { dry_run: false });
  assert.deepEqual(reasons, ["admin api load_member_list", "admin api refresh_cache"]);
  assert.equal(purged.data?.purged, true);
});
