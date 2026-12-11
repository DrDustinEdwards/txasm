import { test } from "node:test";
import assert from "node:assert/strict";
import { EDITION, asRouteContext, db, refusal, request, setUpRouteHarness } from "./route-harness";

// The review page of one abstract: the facts a chair decides on, and only for an abstract of the meeting in the address.
setUpRouteHarness();

async function review(abstractId: string, who = "admin") {
  const { loader } = await import("../app/routes/admin.editions.$editionId.review.$abstractId");
  return loader({
    request: request(`/admin/editions/${EDITION}/review/${abstractId}`, who),
    params: { editionId: EDITION, abstractId },
    context: asRouteContext(),
  } as never) as Promise<{ facts: { label: string; value: string }[] }>;
}

test("the review page lists the abstract's facts", async () => {
  const data = await review("a-f");
  const facts = Object.fromEntries(data.facts.map((f) => [f.label, f.value]));
  assert.equal(facts.Status, "Accepted");
  assert.equal(facts["Presentation Preference"], "Either");
});

test("an abstract of another meeting is not read through this meeting's address", async () => {
  await db
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-rf-other', 'fall-2034', 'Other', 'fall', 2034, 'review', 1, 1)",
    )
    .run();
  const submitter = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!;
  await db
    .prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('rf-other', 'ed-rf-other', ?, 'Elsewhere', 'submitted', 1, 1)",
    )
    .bind(submitter.id)
    .run();
  assert.equal((await refusal(() => review("rf-other")))?.status, 404);
  assert.equal((await refusal(() => review("a-f", "reader")))?.status, 403);
});
