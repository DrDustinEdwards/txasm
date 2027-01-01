import { test } from "node:test";
import assert from "node:assert/strict";
import { asRouteContext, db, refusal, request, setUpRouteHarness } from "./route-harness";

// The Add to Calendar file is served only for an accepted abstract on a published program, under its own meeting's
// address; llms.txt opens with the next meeting and the deadlines that are open.
setUpRouteHarness();

const ics = async (slug: string, ref: string, who?: string) => {
  const { loader } = await import("../app/routes/meetings.$slug.abstracts.$ref.calendar");
  return loader({
    request: request(`/meetings/${slug}/abstracts/${ref}/calendar.ics`, who),
    params: { slug, ref },
    context: asRouteContext(),
  } as never);
};

test("the calendar file is served for a placed abstract and refused everywhere else", async () => {
  const submitter = (await db.prepare("SELECT id FROM user LIMIT 1").first<{ id: string }>())!.id;
  await db.batch([
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-cal', 'fall-2025', 'Held meeting', 'fall', 2025, 'complete', 1, 1), ('ed-cal2', 'spring-2025', 'Other held meeting', 'spring', 2025, 'complete', 1, 1), ('ed-cal3', 'fall-2028', 'Future meeting', 'fall', 2028, 'decisions', 1, 1)",
    ),
    db
      .prepare(
        "INSERT INTO abstract (id, edition_id, submitter_id, title, status, code, created_at, updated_at) VALUES ('a-c1', 'ed-cal', ?1, 'Placed', 'accepted', 'P/1', 1, 1), ('a-c2', 'ed-cal', ?1, 'Withdrawn', 'withdrawn', NULL, 1, 1), ('a-c3', 'ed-cal3', ?1, 'Not out yet', 'accepted', 'P3', 1, 1)",
      )
      .bind(submitter),
    db.prepare(
      "INSERT INTO program_session (id, edition_id, title, starts_at, ends_at, location, sort_order, created_at, updated_at) VALUES ('s-c', 'ed-cal', 'Posters', 1760641200000, 1760646600000, 'Hall B', 1, 1, 1), ('s-c3', 'ed-cal3', 'Posters', 1855335600000, 1855341000000, 'Hall C', 1, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO program_item (id, session_id, abstract_id, kind, sort_order, created_at, updated_at) VALUES ('i-c1', 's-c', 'a-c1', 'poster', 1, 1, 1), ('i-c2', 's-c', 'a-c2', 'poster', 2, 1, 1), ('i-c3', 's-c3', 'a-c3', 'poster', 1, 1, 1)",
    ),
  ]);

  const file = (await ics("fall-2025", "a-c1")) as Response;
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("Content-Type"), "text/calendar; charset=utf-8");
  assert.equal(file.headers.get("Content-Disposition"), 'attachment; filename="P1.ics"');
  const body = await file.text();
  assert.match(body, /\r\nSUMMARY:Placed\r\n/);
  assert.match(body, /\r\nLOCATION:Hall B\r\n/);

  for (const [slug, ref, why] of [
    ["fall-2025", "a-c2", "a withdrawn abstract"],
    ["spring-2025", "a-c1", "another meeting's address"],
    ["fall-2028", "a-c3", "a program not yet published"],
    ["fall-2025", "a-none", "an abstract that does not exist"],
  ]) {
    assert.equal((await refusal(() => ics(slug!, ref!)))?.status, 404, why);
  }
});

test("until the abstracts are public, only the presenter gets their calendar file", async () => {
  const reader = (await db
    .prepare("SELECT id FROM user WHERE email = 'reader@example.com'")
    .first<{ id: string }>())!.id;
  await db.batch([
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-sch', 'spring-2029', 'Scheduled meeting', 'spring', 2029, 'scheduled', 1, 1)",
    ),
    db
      .prepare(
        "INSERT INTO abstract (id, edition_id, submitter_id, title, status, code, created_at, updated_at) VALUES ('a-s', 'ed-sch', ?1, 'Mine', 'accepted', 'UO1', 1, 1)",
      )
      .bind(reader),
    db.prepare(
      "INSERT INTO program_session (id, edition_id, title, starts_at, ends_at, sort_order, created_at, updated_at) VALUES ('s-s', 'ed-sch', 'Orals', 1869663600000, 1869669000000, 1, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO program_item (id, session_id, abstract_id, kind, sort_order, created_at, updated_at) VALUES ('i-s', 's-s', 'a-s', 'talk', 1, 1, 1)",
    ),
  ]);

  const file = (await ics("spring-2029", "a-s", "reader")) as Response;
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("Cache-Control"), "private, no-store");
  const body = (await file.text()).replace(/\r\n /g, "");
  assert.match(body, /\r\nSUMMARY:Mine\r\n/);
  assert.match(body, /\r\nURL:https:\/\/txasm\.org\/my\/abstracts\r\n/);
  for (const who of [undefined, "admin"]) {
    assert.equal((await refusal(() => ics("spring-2029", "a-s", who)))?.status, 404, who);
  }
});

test("llms.txt opens with the next meeting and the registration that is open", async () => {
  const { loader } = await import("../app/routes/llms");
  const response = (await loader({
    request: request("/llms.txt"),
    params: {},
    context: asRouteContext(),
  } as never)) as Response;
  const text = await response.text();
  const next = text.split("## Next meeting")[1]?.split("\n## ")[0] ?? "";
  assert.match(next, /The CSV meeting has no date yet\./);
  assert.match(next, /Registration is open: https:\/\/txasm\.org\/registration/);
  assert.doesNotMatch(next, /Abstracts are open/, "submission is not open for it");
  assert.ok(text.indexOf("## Next meeting") < text.indexOf("## Site"), "before the site's pages");
});

test("the address of an abstract whose id was renamed moves to its new one", async () => {
  const { loader } = await import("../app/routes/meetings.$slug.abstracts.$ref");
  const moved = await refusal(() =>
    loader({
      request: request("/meetings/fall-2024/abstracts/fix-r3b-f24-ugp18"),
      params: { slug: "fall-2024", ref: "fix-r3b-f24-ugp18" },
      context: asRouteContext(),
    } as never),
  );
  assert.equal(moved?.status, 301);
  assert.match(moved.headers.get("Location")!, /\/meetings\/fall-2024\/abstracts\/[0-9a-f-]{36}$/);
});

test("an early price ending and the meeting starting or ending each count as a date passed", async () => {
  const { getDataAccess } = await import("../app/lib/data-access");
  const { workerEnv } = await import("./route-harness");
  const da = getDataAccess(workerEnv as unknown as Env);
  const day = 86_400_000;
  const [start, end, early] = [100 * day, 102 * day, 50 * day];
  await db.batch([
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, meeting_ends_at, created_at, updated_at) VALUES ('ed-dates', 'fall-2031', 'Dated meeting', 'fall', 2031, 'registration_open', ?, ?, 1, 1)",
      )
      .bind(start, end),
    db
      .prepare(
        "INSERT INTO registration_category (id, edition_id, label, amount_cents, currency, active, sort_order, created_at, kind, early_amount_cents, early_until) VALUES ('rc-early', 'ed-dates', 'Faculty', 13000, 'usd', 1, 1, 1, 'attendance', 11000, ?)",
      )
      .bind(early),
  ]);
  const passed = (at: number) =>
    da.editions.countDatesPassed(new Date(at), new Date(at + 2 * 60_000));
  // A deadline holds through its own minute, so the span that ends a minute after it is the one that counts it.
  assert.equal(await passed(early - 60_000), 1, "the early price ended");
  assert.equal(await passed(start - 60_000), 1, "the meeting started");
  assert.equal(await passed(end - 60_000), 1, "the meeting ended");
  assert.equal(await passed(early + day), 0, "no date in the span");
});
