import { test } from "node:test";
import assert from "node:assert/strict";
import { EDITION, asRouteContext, db, refusal, request, setUpRouteHarness } from "./route-harness";

// The meeting overview and its settings page, as the Worker serves them: the overview opens for whoever may read the
// meeting and shows only the figures that person may act on; the settings form saves the name and every other field in
// one action; the stage changes from the overview.
setUpRouteHarness();

const post = (path: string, who: string, fields: Record<string, string>) =>
  request(path, who, { method: "POST", body: new URLSearchParams(fields) });
const params = { editionId: EDITION };
const base = `/admin/editions/${EDITION}`;

async function overview(who?: string) {
  const { loader } = await import("../app/routes/admin.editions.$editionId");
  return loader({ request: request(base, who), params, context: asRouteContext() } as never);
}

test("the overview opens for an admin with every figure, and is refused to a reader", async () => {
  const data = (await overview("admin")) as Awaited<ReturnType<typeof overview>> & {
    can: Record<string, boolean>;
    registrations: { registered: number; received: number } | null;
    figures: { abstracts: { status: string; count: number }[] } | null;
  };
  assert.equal(data.edition.id, EDITION);
  assert.deepEqual(data.can, { settings: true, registrations: true, chair: true });
  assert.equal(data.registrations?.registered, 1);
  assert.deepEqual(data.figures?.abstracts, [{ status: "accepted", count: 1 }]);
  assert.equal((await refusal(() => overview("reader")))?.status, 403);
});

test("a chair of the meeting reads the overview and sets its stage, and a chair of another meeting does neither", async () => {
  const reader = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!;
  await db
    .prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g-chair', ?, 'chair', ?, 'active', 1)",
    )
    .bind(reader.id, EDITION)
    .run();
  const data = (await overview("reader")) as unknown as {
    can: Record<string, boolean>;
    registrations: unknown;
    figures: unknown;
    tour: boolean;
  };
  assert.deepEqual(data.can, {
    settings: true,
    registrations: true,
    chair: true,
  });
  assert.ok(data.registrations && data.figures);
  // The tour is offered to a chair until this browser has taken or hidden it, which a cookie of its own records.
  assert.equal(data.tour, true);
  const { tourSeen } = await import("../app/components/admin-help");
  assert.equal(tourSeen("theme=dark; txasm-tour=seen"), true);
  assert.equal(tourSeen("not-txasm-tour=seen; txasm-tour=seenish"), false);
  assert.equal(tourSeen(null), false);
  // A grant for another meeting opens nothing here, the stage included.
  await db
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-elsewhere', 'fall-2031', 'Elsewhere', 'fall', 2031, 'draft', 1, 1)",
    )
    .run();
  await db.prepare("UPDATE role_grant SET edition_id = 'ed-elsewhere' WHERE id = 'g-chair'").run();
  await assert.rejects(overview("reader"));
  const { action } = await import("../app/routes/admin.editions.$editionId");
  const refused = await refusal(() =>
    action({
      request: post(base, "reader", { intent: "stage", status: "draft" }),
      params,
      context: asRouteContext(),
    } as never),
  );
  assert.equal(refused?.status, 403);
  await db.prepare("DELETE FROM role_grant WHERE id = 'g-chair'").run();
});

test("the stage changes from the overview and nowhere else on that page", async () => {
  const { action } = await import("../app/routes/admin.editions.$editionId");
  const run = (fields: Record<string, string>) =>
    action({
      request: post(base, "admin", fields),
      params,
      context: asRouteContext(),
    } as never);
  assert.deepEqual(await run({ intent: "stage", status: "review" }), {
    ok: "The stage is now Review.",
  });
  const row = await db.prepare("SELECT status FROM edition WHERE id = ?").bind(EDITION).first();
  assert.equal(row?.status, "review");
  assert.deepEqual(await run({ intent: "stage", status: "someday" }), {
    error: "Choose a valid stage.",
  });
});

test("one Save on the settings page saves the name with the rest, and moves the address only with the season and year", async () => {
  const { action, loader } = await import("../app/routes/admin.editions.$editionId.settings");
  const settings = `${base}/settings`;
  const form = (extra: Record<string, string>) => ({
    intent: "save",
    status: "registration_open",
    name: "CSV meeting",
    season: "spring",
    year: "2027",
    venueName: "Example Hall",
    paymentInstructions: "Pay by check to Example Treasurer.",
    ...extra,
  });
  const run = (fields: Record<string, string>) =>
    action({
      request: post(settings, "admin", fields),
      params,
      context: asRouteContext(),
    } as never);
  const read = () =>
    db
      .prepare(
        "SELECT name, slug, season, year, status, venue_name AS venue FROM edition WHERE id = ?",
      )
      .bind(EDITION)
      .first();

  // A new name and a new venue in one save: both stick, and the address follows the season and year.
  assert.deepEqual(await run(form({ name: "CSV Renamed Meeting" })), { ok: "Settings saved." });
  assert.deepEqual(await read(), {
    name: "CSV Renamed Meeting",
    slug: "spring-2027",
    season: "spring",
    year: 2027,
    status: "registration_open",
    venue: "Example Hall",
  });
  // A new season and year move the address, in the same save.
  assert.deepEqual(await run(form({ name: "CSV Renamed Meeting", season: "fall", year: "2028" })), {
    ok: "Settings saved.",
  });
  assert.equal((await read())?.slug, "fall-2028");
  // A bad year is refused by its own validation and the rest is still saved, with the message naming the name.
  const bad = (await run(form({ name: "CSV Renamed Meeting", season: "fall", year: "1800" }))) as {
    error?: string;
  };
  assert.match(bad.error ?? "", /^The other changes are saved, but the name was not: /);
  // A date that falls before its opening date is refused before anything is written.
  const early = (await run(
    form({
      registrationOpensAt: "2027-03-01T10:00",
      registrationClosesAt: "2027-02-01T10:00",
      venueName: "Never Saved",
    }),
  )) as { error?: string };
  assert.ok(early.error);
  assert.notEqual((await read())?.venue, "Never Saved");
  // Nor is anything written when a later field is refused: the abstracts list note is too long.
  const long = (await run(form({ venueName: "Never Saved", listNote: "x".repeat(501) }))) as {
    error?: string;
  };
  assert.match(long.error ?? "", /abstracts list note/);
  assert.notEqual((await read())?.venue, "Never Saved");
  // The page loads with the form's values.
  const loaded = (await loader({
    request: request(settings, "admin"),
    params,
    context: asRouteContext(),
  } as never)) as { edition: { name: string } };
  assert.equal(loaded.edition.name, "CSV Renamed Meeting");
});

test("a test meeting's chair is given its private link on Settings, without the admin's controls", async () => {
  const { loader } = await import("../app/routes/admin.editions.$editionId.settings");
  const settings = async (who: string, editionId: string) =>
    (await loader({
      request: request(`/admin/editions/${editionId}/settings`, who),
      params: { editionId },
      context: asRouteContext(),
    } as never)) as unknown as { testMeeting: { admin: boolean; link: string | null } | null };
  const reader = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!;
  await db.batch([
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, is_test, test_token, created_at, updated_at) VALUES ('ed-try', 'test-fall-2200', 'Try', 'fall', 2200, 'draft', 1, 'tok-try', 1, 1)",
    ),
    db
      .prepare(
        "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g-try', ?, 'chair', 'ed-try', 'active', 1), ('g-real', ?, 'chair', ?, 'active', 1)",
      )
      .bind(reader.id, reader.id, EDITION),
  ]);
  const chairs = (await settings("reader", "ed-try")).testMeeting;
  assert.equal(chairs?.admin, false);
  assert.match(chairs?.link ?? "", /\/test-meeting\/test-fall-2200\/tok-try$/);
  // A real meeting has no link to give, so its chair gets no Test Meeting section; an admin always has it.
  assert.equal((await settings("reader", EDITION)).testMeeting, null);
  assert.equal((await settings("admin", "ed-try")).testMeeting?.admin, true);
  await db.prepare("DELETE FROM role_grant WHERE id IN ('g-try', 'g-real')").run();
});
