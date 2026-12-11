import { test } from "node:test";
import assert from "node:assert/strict";
import { EDITION, asRouteContext, db, refusal, request, setUpRouteHarness } from "./route-harness";

// Accepting many abstracts at once asks first. The first post decides nothing and answers with the abstracts it would
// accept and a token signed for exactly them; only a post that carries that token, with those abstracts and that
// presentation type, saves decisions.
setUpRouteHarness();

const base = `/admin/editions/${EDITION}/decisions`;
const params = { editionId: EDITION };
const post = (who: string, fields: [string, string][]) =>
  request(base, who, { method: "POST", body: new URLSearchParams(fields) });

type Answer = {
  error?: string;
  ok?: string;
  confirm?: { type: string; token: string; left: number; rows: { id: string; name: string }[] };
};
async function run(who: string, fields: [string, string][]) {
  const { action } = await import("../app/routes/admin.editions.$editionId.decisions");
  return (await action({
    request: post(who, fields),
    params,
    context: asRouteContext(),
  } as never)) as Answer;
}
const decisions = async () =>
  (
    await db
      .prepare("SELECT abstract_id FROM decision ORDER BY abstract_id")
      .all<{ abstract_id: string }>()
  ).results.map((r: { abstract_id: string }) => r.abstract_id);
const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

test("accepting many asks first, names the abstracts, and decides nothing", async () => {
  const submitter = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!;
  const insert = db.prepare(
    "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1)",
  );
  await db.batch([
    insert.bind("dc-1", EDITION, submitter.id, "First under review", "under_review"),
    insert.bind("dc-2", EDITION, submitter.id, "Second under review", "submitted"),
    insert.bind("dc-3", EDITION, submitter.id, "Third under review", "submitted"),
    insert.bind("dc-withdrawn", EDITION, submitter.id, "Withdrawn one", "withdrawn"),
  ]);
  await db
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-dc-other', 'fall-2033', 'Other meeting', 'fall', 2033, 'review', 1, 1)",
    )
    .run();
  await db.batch([
    insert.bind("dc-other", "ed-dc-other", submitter.id, "Another meeting's", "submitted"),
  ]);

  const before = await decisions();
  const answer = await run("admin", [
    ["intent", "accept-many"],
    ["presentationType", "poster"],
    ["abstractId", "dc-1"],
    ["abstractId", "dc-2"],
    ["abstractId", "dc-withdrawn"],
    ["abstractId", "dc-other"],
  ]);
  assert.ok(answer.confirm, "the first post answers with a confirmation");
  // Only this meeting's undecided abstracts are named; the rest are counted as left out.
  assert.deepEqual(ids(answer.confirm.rows), ["dc-1", "dc-2"]);
  assert.equal(answer.confirm.left, 2);
  assert.equal(answer.confirm.type, "poster");
  assert.deepEqual(await decisions(), before, "asking saved no decision");
});

test("the confirming post saves decisions for exactly the abstracts that were shown", async () => {
  const shown = await run("admin", [
    ["intent", "accept-many"],
    ["presentationType", "oral"],
    ["abstractId", "dc-1"],
    ["abstractId", "dc-2"],
  ]);
  const { token } = shown.confirm!;
  const confirmed = (fields: [string, string][], type = "oral") =>
    [["intent", "accept-many"], ["presentationType", type], ["confirmToken", token], ...fields] as [
      string,
      string,
    ][];

  // An abstract added after the confirmation was shown is refused, and nothing is saved.
  const widened = await run(
    "admin",
    confirmed([
      ["abstractId", "dc-1"],
      ["abstractId", "dc-2"],
      ["abstractId", "dc-3"],
    ]),
  );
  assert.match(widened.error ?? "", /selection changed/);
  // So is one left out, or the same rows with another presentation type.
  assert.match(
    (await run("admin", confirmed([["abstractId", "dc-1"]]))).error ?? "",
    /selection changed/,
  );
  assert.match(
    (
      await run(
        "admin",
        confirmed(
          [
            ["abstractId", "dc-1"],
            ["abstractId", "dc-2"],
          ],
          "poster",
        ),
      )
    ).error ?? "",
    /selection changed/,
  );
  assert.ok(!(await decisions()).some((id: string) => id.startsWith("dc-")));

  // Another person cannot use it either.
  const reader = await refusal(() =>
    run(
      "reader",
      confirmed([
        ["abstractId", "dc-1"],
        ["abstractId", "dc-2"],
      ]),
    ),
  );
  assert.equal(reader?.status, 403);

  const done = await run(
    "admin",
    confirmed([
      ["abstractId", "dc-1"],
      ["abstractId", "dc-2"],
    ]),
  );
  assert.match(done.ok ?? "", /Saved 2 decisions, not released yet/);
  assert.deepEqual(
    (await decisions()).filter((id: string) => id.startsWith("dc-")),
    ["dc-1", "dc-2"],
  );
  const kept = await db
    .prepare("SELECT presentation_type AS type FROM decision WHERE abstract_id = 'dc-1'")
    .first<{ type: string }>();
  assert.equal(kept?.type, "oral");
});

test("without a token nothing is saved, and a post with none of the rows eligible says so", async () => {
  const none = await run("admin", [
    ["intent", "accept-many"],
    ["presentationType", "poster"],
    ["abstractId", "dc-1"],
  ]);
  assert.ok(
    none.error && !none.confirm,
    "dc-1 already has a decision, so there is nothing to confirm",
  );
  const forged = await run("admin", [
    ["intent", "accept-many"],
    ["presentationType", "poster"],
    ["confirmToken", "not-a-real-token"],
    ["abstractId", "dc-3"],
  ]);
  assert.match(forged.error ?? "", /selection changed/);
  assert.ok(!(await decisions()).includes("dc-3"));
});
