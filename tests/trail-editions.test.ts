import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import { getDataAccess } from "../app/lib/data-access";
import { applyMigrations } from "./d1";

// A meeting that was held appears on the Trail from its edition, with no hand-made trail row.
let mf: Miniflare;
let da: ReturnType<typeof getDataAccess>;
const past = (y: number) => Date.parse(`${y}-10-17T05:00:00Z`);

before(async () => {
  mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok') } }",
    d1Databases: ["DB"],
  });
  const db = await mf.getD1Database("DB");
  await applyMigrations(db);
  const ed = (
    id: string,
    season: string,
    year: number,
    status: string,
    city: string | null,
    end: number | null,
  ) =>
    db.prepare(
      `INSERT INTO edition (id, slug, name, season, year, status, city, meeting_ends_at, created_at, updated_at) VALUES ('${id}', '${id}', '${id}', '${season}', ${year}, '${status}', ${city ? `'${city}'` : "NULL"}, ${end}, 1, 1)`,
    );
  // The migrations load the whole history; the test uses its own few rows.
  await db.batch([
    db.prepare("DELETE FROM trail_meeting"),
    db.prepare("DELETE FROM trail_city"),
    db.prepare(
      "INSERT INTO trail_city (id, name, region, latitude, longitude, created_at, updated_at) VALUES ('c-hou', 'Houston', NULL, 29.76, -95.37, 1, 1), ('c-no', 'New Orleans', 'LA', 29.95, -90.07, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO trail_meeting (id, year, season, city_id, virtual, no_meeting, created_at, updated_at) VALUES ('t1', 2026, 'spring', 'c-hou', 0, 0, 1, 1), ('t2', 2025, 'fall', 'c-hou', 0, 0, 1, 1)",
    ),
    ed("e-fall26", "fall", 2026, "archived", "Houston, TX", past(2026)),
    ed("e-spring26", "spring", 2026, "archived", "Dallas, TX", past(2026)),
    ed("e-fall25", "fall", 2025, "archived", "Houston, TX", past(2025)),
    ed("e-virtual", "fall", 2024, "archived", "Virtual", past(2024)),
    ed("e-draft", "fall", 2023, "draft", "Houston, TX", past(2023)),
    ed(
      "e-future",
      "fall",
      2099,
      "registration_open",
      "Houston, TX",
      Date.parse("2099-10-17T05:00:00Z"),
    ),
    ed("e-nocity", "spring", 2022, "archived", null, past(2022)),
    ed("e-nomatch", "spring", 2021, "archived", "Tyler, TX", past(2021)),
  ]);
  da = getDataAccess({ DB: db } as unknown as Env);
});
after(() => mf.dispose());

test("a held meeting with no trail row is on the Trail, once", async () => {
  const page = await da.trail.getPage();
  const key = (m: { year: number; season: string }) => `${m.year}-${m.season}`;
  const keys = page.meetings.map(key);
  assert.equal(new Set(keys).size, keys.length, "no meeting twice");
  assert.ok(keys.includes("2026-fall"), "Fall 2026 comes from its edition");
  assert.ok(keys.includes("2024-fall"));
  assert.ok(keys.includes("2021-spring"));
  // Not held yet, a draft, or no city: left off. 2025 fall and 2026 spring have trail rows, so they are not repeated.
  for (const left of ["2099-fall", "2023-fall", "2022-spring"])
    assert.ok(!keys.includes(left), left);
  const fall26 = page.meetings.find((m) => key(m) === "2026-fall");
  assert.equal(fall26?.cityId, "c-hou", "Houston, TX is the trail's Houston");
  assert.equal(
    page.meetings.find((m) => key(m) === "2026-spring")?.cityId,
    "c-hou",
    "the trail row wins",
  );
  assert.equal(page.meetings.find((m) => key(m) === "2024-fall")?.virtual, true);
  const noMatch = page.meetings.find((m) => key(m) === "2021-spring");
  assert.deepEqual([noMatch?.cityId, noMatch?.place], [null, "Tyler, TX"]);
  // Houston's years include the derived meeting; the unmatched Tyler is not a map city.
  const houston = page.cities.find((c) => c.name === "Houston");
  assert.deepEqual(houston?.meetings.map((m) => key(m)).sort(), [
    "2025-fall",
    "2026-fall",
    "2026-spring",
  ]);
  assert.ok(!page.cities.some((c) => c.name === "Tyler"));
});

test("the counts include them, and the admin sees only the trail's own rows", async () => {
  const summary = await da.trail.summary();
  // trail rows 2 + fall 2026, virtual 2024, Tyler 2021
  assert.equal(summary?.meetings, 5);
  assert.equal(summary?.cities, 1);
  assert.equal((await da.trail.getPage({ stored: true })).meetings.length, 2);
});
