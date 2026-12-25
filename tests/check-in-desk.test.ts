import { test } from "node:test";
import assert from "node:assert/strict";
import { EDITION, asRouteContext, db, refusal, request, setUpRouteHarness } from "./route-harness";

// The check-in desk's page: its tally, and that a row edited by id belongs to the meeting in the address.
setUpRouteHarness();

const file = "../app/routes/admin.editions.$editionId.check-in";
const path = (id: string) => `/admin/editions/${id}/check-in`;

const post = (id: string, fields: Record<string, string>, who = "admin") =>
  request(path(id), who, { method: "POST", body: new URLSearchParams(fields) });

test("the tally counts who is in, who is registered and who has not arrived", async () => {
  const { loader } = await import(file);
  const load = async () =>
    (
      await loader({
        request: request(path(EDITION), "admin"),
        params: { editionId: EDITION },
        context: asRouteContext(),
      } as never)
    ).counts;
  assert.deepEqual(await load(), { here: 0, active: 1, waiting: 1 });
  await db.prepare("UPDATE registration SET checked_in_at = 5").run();
  assert.deepEqual(await load(), { here: 1, active: 1, waiting: 0 });
  await db.prepare("UPDATE registration SET checked_in_at = NULL").run();
});

test("a registration is checked in only from its own meeting's desk, and undone the same way", async () => {
  const { action } = await import(file);
  await db
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-other', 'other-2027', 'Other meeting', 'fall', 2027, 'registration_open', 1, 1)",
    )
    .run();
  const { id } = (await db.prepare("SELECT id FROM registration").first<{ id: string }>())!;
  const run = (edition: string, fields: Record<string, string>) =>
    action({
      request: post(edition, fields),
      params: { editionId: edition },
      context: asRouteContext(),
    } as never);
  const wrong = await run("ed-other", { intent: "checkin", registrationId: id });
  assert.ok(!("ok" in wrong), "another meeting's desk does not check the row in");
  const row = () =>
    db.prepare("SELECT checked_in_at AS at FROM registration").first<{ at: number | null }>();
  assert.equal((await row())!.at, null);
  assert.deepEqual(await run(EDITION, { intent: "checkin", registrationId: id }), {
    ok: "Checked in.",
  });
  assert.ok((await row())!.at);
  assert.deepEqual(await run(EDITION, { intent: "checkout", registrationId: id }), {
    ok: "Check-in undone.",
  });
  assert.equal((await row())!.at, null);
});

test("the desk is for people who run registrations: a reader is refused", async () => {
  const { loader } = await import(file);
  const refused = await refusal(() =>
    loader({
      request: request(path(EDITION), "reader"),
      params: { editionId: EDITION },
      context: asRouteContext(),
    } as never),
  );
  assert.equal(refused?.status, 403);
});

test("opening the badges as a page, to check their layout, does not mark them printed", async () => {
  const { action } = await import("../app/routes/admin.editions.$editionId.badges.pdf");
  const response = await action({
    request: request(`/admin/editions/${EDITION}/badges/pdf?preview=1`, "admin", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "http://localhost:5173",
      },
      body: new URLSearchParams({ intent: "badges", who: "all" }),
    }),
    params: { editionId: EDITION },
    context: asRouteContext(),
  } as never);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Quillfeather/);
  const marked = await db
    .prepare("SELECT count(*) AS n FROM registration WHERE badge_printed_at IS NOT NULL")
    .first<{ n: number }>();
  assert.equal(marked?.n, 0);
});
