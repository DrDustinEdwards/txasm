import { test } from "node:test";
import assert from "node:assert/strict";
import { ForbiddenError } from "../app/lib/data-access/core";
import { EDITION, asRouteContext, db, refusal, request, setUpRouteHarness } from "./route-harness";

// The actions the 2026-12-09 flow fixes added refuse the wrong person: a reader is not the meeting's chair or an admin,
// and deletes no one else's draft.
setUpRouteHarness();

const post = (path: string, who: string, fields: Record<string, string>) =>
  request(path, who, { method: "POST", body: new URLSearchParams(fields) });

async function refusedStatus(
  file: string,
  path: string,
  params: Record<string, string>,
  fields: Record<string, string>,
) {
  const { action } = await import(file);
  const refused = await refusal(() =>
    action({ request: post(path, "reader", fields), params, context: asRouteContext() } as never),
  );
  return refused?.status;
}

test("a reader cannot record a judging result as an award", async () => {
  assert.equal(
    await refusedStatus(
      "../app/routes/admin.editions.$editionId.judging.results",
      `/admin/editions/${EDITION}/judging/results`,
      { editionId: EDITION },
      { intent: "record-award", abstractId: "a-f", awardId: "x", placement: "1st" },
    ),
    403,
  );
});

test("a reader cannot copy certificate wording into a meeting", async () => {
  assert.equal(
    await refusedStatus(
      "../app/routes/admin.editions.$editionId.certificates",
      `/admin/editions/${EDITION}/certificates`,
      { editionId: EDITION },
      { intent: "copy", fromEditionId: "elsewhere" },
    ),
    403,
  );
});

test("a reader cannot change a meeting's options, the settings or the national meetings", async () => {
  assert.equal(
    await refusedStatus(
      "../app/routes/admin.editions.$editionId.settings",
      `/admin/editions/${EDITION}/settings`,
      { editionId: EDITION },
      { intent: "save", status: "draft", hideAuthorsFromReviewers: "on" },
    ),
    403,
  );
  assert.equal(
    await refusedStatus(
      "../app/routes/admin.editions.$editionId",
      `/admin/editions/${EDITION}`,
      { editionId: EDITION },
      { intent: "stage", status: "draft" },
    ),
    403,
  );
  assert.equal(
    await refusedStatus(
      "../app/routes/admin.settings",
      "/admin/settings",
      {},
      { refundsEndAtEarlyDeadline: "on" },
    ),
    403,
  );
  assert.equal(
    await refusedStatus(
      "../app/routes/admin.trail",
      "/admin/trail",
      {},
      { intent: "national-create", year: "2030", city: "Austin", name: "Sample" },
    ),
    403,
  );
});

test("My Abstracts deletes a reader's own draft and no one else's", async () => {
  const admin = (await db
    .prepare("SELECT id FROM user WHERE email = 'admin@example.com'")
    .first<{ id: string }>())!;
  const reader = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!;
  await db
    .prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('d-admin', ?1, ?2, 'Not yours', 'draft', 1, 1), ('d-reader', ?1, ?3, 'Yours', 'draft', 1, 1)",
    )
    .bind(EDITION, admin.id, reader.id)
    .run();
  const { action } = await import("../app/routes/my.abstracts");
  const run = (abstractId: string) =>
    action({
      request: post("/my/abstracts", "reader", { intent: "delete-draft", abstractId }),
      params: {},
      context: asRouteContext(),
    } as never);
  await assert.rejects(run("d-admin"), ForbiddenError);
  assert.ok(await db.prepare("SELECT id FROM abstract WHERE id = 'd-admin'").first());
  // A submitted or accepted abstract of their own is not a draft either.
  assert.deepEqual(await run("a-f"), {
    error: "Only a draft can be deleted. Withdraw a submitted abstract instead.",
  });
  assert.deepEqual(await run("d-reader"), { ok: "Draft deleted." });
  assert.equal(await db.prepare("SELECT id FROM abstract WHERE id = 'd-reader'").first(), null);
});
