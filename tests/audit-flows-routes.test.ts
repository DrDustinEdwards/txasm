import { test } from "node:test";
import assert from "node:assert/strict";
import { fromDateTimeLocal } from "capsomer/behavior/field";
import { centralDay, MEETING_ZONE } from "../app/lib/format";
import { addDays } from "@dustinedwards/site-runtime/time";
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
  await assert.rejects(run("d-admin"), (thrown: Response) => thrown.status === 403);
  assert.ok(await db.prepare("SELECT id FROM abstract WHERE id = 'd-admin'").first());
  // A submitted or accepted abstract of their own is not a draft either.
  assert.deepEqual(await run("a-f"), {
    error: "Only a draft can be deleted. Withdraw a submitted abstract instead.",
  });
  assert.deepEqual(await run("d-reader"), { ok: "Draft deleted." });
  assert.equal(await db.prepare("SELECT id FROM abstract WHERE id = 'd-reader'").first(), null);
});

test("a refused receipt answers 404, not a server error", async () => {
  const { loader } = await import("../app/routes/registrations.$registrationId.receipt");
  const response = await refusal(() =>
    loader({
      request: request("/registrations/no-such/receipt", "reader"),
      params: { registrationId: "no-such" },
      context: asRouteContext(),
    } as never),
  );
  assert.equal(response?.status, 404);
});

test("a refused certificate answers 403, 404 or 400, not a server error, and the preview allows its own page", async () => {
  const { loader } = await import("../app/routes/certificates.$editionId.$kind");
  const load = (who: string, kind: string, query = "", editionId = EDITION) =>
    loader({
      request: request(`/certificates/${editionId}/${kind}${query}`, who),
      params: { editionId, kind },
      context: asRouteContext(),
    } as never);
  const status = async (...args: Parameters<typeof load>) =>
    (await refusal(() => load(...args)))?.status;
  assert.equal(await status("reader", "award", "?key=someone-else"), 403);
  assert.equal(await status("admin", "award", "?key=no-such"), 404);
  assert.equal(await status("admin", "award", "", "no-such-meeting"), 404);
  await db.batch([
    db.prepare(
      "INSERT INTO award (id, slug, name, created_at, updated_at) VALUES ('aw-r', 'sample', 'Sample', 1, 1)",
    ),
    db
      .prepare(
        "INSERT INTO award_recipient (id, award_id, edition_id, year, person_name, sort_order, created_at, updated_at) VALUES ('ar-r', 'aw-r', ?, '2027', 'Bea Bell', 0, 1, 1)",
      )
      .bind(EDITION),
    db
      .prepare(
        "INSERT INTO edition_certificate (edition_id, released_at, created_at, updated_at) VALUES (?, 1, 1, 1)",
      )
      .bind(EDITION),
    db.prepare("UPDATE registration SET checked_in_at = 1, payment_status = 'paid'"),
    db.prepare("UPDATE edition SET meeting_starts_at = 1 WHERE id = ?").bind(EDITION),
  ]);
  assert.equal(await status("reader", "award", "?key=ar-r"), 404);
  const unset = await refusal(() => load("admin", "attendance"));
  assert.equal(unset?.status, 400);
  assert.match(await unset!.text(), /wording/);

  const preview = await load("admin", "award", "?preview=1");
  assert.match(
    preview.headers.get("Content-Security-Policy") ?? "",
    /style-src[^;]*'unsafe-inline'/,
  );
});

test("Settings marks every field in error at once and saves nothing", async () => {
  const { action } = await import("../app/routes/admin.settings");
  const save = (fields: Record<string, string>) =>
    action({
      request: post("/admin/settings", "admin", {
        defaultAbstractWordLimit: "300",
        activeMonths: "24",
        deletedRecordYears: "7",
        ...fields,
      }),
      params: {},
      context: asRouteContext(),
    } as never);
  assert.deepEqual(await save({ shortName: "Kept" }), { ok: "Settings saved." });
  const refused = (await save({
    shortName: "Lost",
    contactEmail: "nobody",
    foundingYear: "soon",
    defaultAbstractWordLimit: "1000000000",
    activeMonths: "",
    deletedRecordYears: "1000000",
    footerLinks: JSON.stringify([
      { label: "Fine", url: "/awards" },
      { label: "Bare", url: "http://" },
    ]),
  })) as { fieldErrors: { id: string; text: string }[] };
  assert.deepEqual(
    refused.fieldErrors.map((e) => e.id),
    [
      "foundingYear",
      "contactEmail",
      "footer",
      "defaultAbstractWordLimit",
      "activeMonths",
      "deletedRecordYears",
    ],
  );
  const row = await db.prepare("SELECT short_name AS name FROM platform_settings").first();
  assert.equal(row?.name, "Kept");
});

test("the admin home counts a deadline in Central calendar days", async () => {
  const { loader } = await import("../app/routes/admin");
  const daysTo = async (days: number, time: string) => {
    const at = fromDateTimeLocal(`${addDays(centralDay(new Date()), days)}T${time}`, MEETING_ZONE)!;
    await db
      .prepare(
        "UPDATE edition SET status = 'submission_open', submission_deadline = ? WHERE id = ?",
      )
      .bind(at.getTime(), EDITION)
      .run();
    const page = await loader({
      request: request("/admin", "admin"),
      params: {},
      context: asRouteContext(),
    } as never);
    return page.deadline?.days;
  };
  assert.equal(await daysTo(0, "23:59"), 0);
  assert.equal(await daysTo(1, "00:30"), 1);
  assert.equal(await daysTo(2, "23:59"), 2);
});

test("a signed-out visitor to a file goes to sign-in, and to the account page comes back after it", async () => {
  const certificate = await import("../app/routes/certificates.$editionId.$kind");
  const account = await import("../app/routes/account");
  const path = `/certificates/${EDITION}/award`;
  const args = (at: string) =>
    ({
      request: request(at),
      params: { editionId: EDITION, kind: "award" },
      context: asRouteContext(),
    }) as never;
  const toFile = await refusal(() =>
    certificate.middleware[0](args(path), () => certificate.loader(args(path))),
  );
  assert.equal(toFile?.headers.get("Location"), `/login`);
  const toAccount = await refusal(() => account.loader(args("/account")));
  assert.equal(toAccount?.headers.get("Location"), "/login?next=%2Faccount");
});

test("a refused file is handed to the loader, which throws it for the error page", async () => {
  const { middleware, loader } =
    await import("../app/routes/registrations.$registrationId.receipt");
  const args = {
    request: request("/registrations/no-such/receipt", "reader"),
    params: { registrationId: "no-such" },
    context: asRouteContext(),
  } as never;
  const response = await refusal(() => middleware[0](args, async () => loader(args)));
  assert.equal(response?.status, 404);
});

test("starting an abstract opens the empty draft again, and a written one is left alone", async () => {
  const { action } = await import("../app/routes/submit.$slug");
  await db
    .prepare(
      "UPDATE edition SET status = 'submission_open', submission_opens_at = NULL, submission_deadline = NULL WHERE id = ?",
    )
    .bind(EDITION)
    .run();
  const edition = await db
    .prepare("SELECT slug FROM edition WHERE id = ?")
    .bind(EDITION)
    .first<{ slug: string }>();
  const start = async () =>
    (
      (await action({
        request: post(`/submit/${edition!.slug}`, "reader", {}),
        params: { slug: edition!.slug },
        context: asRouteContext(),
      } as never)) as Response
    ).headers.get("Location");
  const first = await start();
  assert.match(first ?? "", /^\/abstracts\/.+\/edit$/);
  assert.equal(await start(), first);
  await db
    .prepare("UPDATE abstract SET title = 'Written' WHERE id = ?")
    .bind(first!.split("/")[2])
    .run();
  assert.notEqual(await start(), first);
});
