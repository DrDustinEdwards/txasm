import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import { getDataAccess } from "../app/lib/data-access";
import { applyMigrations } from "./d1";
import { storageOnly } from "./miniflare-options";

// A meeting that was held appears on the Trail from its edition, with no hand-made trail row.
let mf: Miniflare;
let da: ReturnType<typeof getDataAccess>;
const past = (y: number) => Date.parse(`${y}-10-17T05:00:00Z`);

before(async () => {
  mf = new Miniflare(storageOnly(["DB"]));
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
    page.meetings.find((m) => key(m) === "2026-spring")?.place,
    "Dallas, TX",
    "the edition's city wins over the trail row's",
  );
  assert.equal(page.meetings.find((m) => key(m) === "2024-fall")?.virtual, true);
  const noMatch = page.meetings.find((m) => key(m) === "2021-spring");
  assert.deepEqual([noMatch?.cityId, noMatch?.place], [null, "Tyler, TX"]);
  // Houston's years include the derived meeting; the unmatched Tyler is not a map city.
  const houston = page.cities.find((c) => c.name === "Houston");
  assert.deepEqual(houston?.meetings.map((m) => key(m)).sort(), ["2025-fall", "2026-fall"]);
  assert.ok(!page.cities.some((c) => c.name === "Tyler"));
});

test("a trail row's place comes from its edition, when that names one; its note stays", async () => {
  const db = await mf.getD1Database("DB");
  const row = (id: string, year: number, city: string | null, virtual = 0) =>
    db.prepare(
      `INSERT INTO trail_meeting (id, year, season, city_id, virtual, no_meeting, note, created_at, updated_at) VALUES ('${id}', ${year}, 'spring', ${city ? `'${city}'` : "NULL"}, ${virtual}, 0, 'note ${id}', 1, 1)`,
    );
  const ed = (year: number, status: string, city: string | null, isTest = 0) =>
    db.prepare(
      `INSERT INTO edition (id, slug, name, season, year, status, city, is_test, created_at, updated_at) VALUES ('p${year}', 'p${year}', 'p', 'spring', ${year}, '${status}', ${city ? `'${city}'` : "NULL"}, ${isTest}, 1, 1)`,
    );
  await db.batch([
    row("moved", 2010, "c-hou"),
    ed(2010, "archived", "New Orleans, LA"),
    row("blank", 2011, "c-hou"),
    ed(2011, "archived", null),
    row("draft", 2012, "c-hou"),
    ed(2012, "draft", "Dallas, TX"),
    row("test", 2013, "c-hou"),
    ed(2013, "archived", "Dallas, TX", 1),
    row("online", 2014, "c-hou", 1),
    ed(2014, "archived", "Virtual"),
    row("flag", 2015, null, 1),
    ed(2015, "archived", "Houston, TX"),
  ]);
  const { meetings } = await da.trail.getPage();
  const at = (year: number) => {
    const m = meetings.find((x) => x.year === year && x.season === "spring");
    return [m?.place, m?.virtual, m?.note];
  };
  assert.deepEqual(at(2010), ["New Orleans, LA", false, "note moved"]);
  assert.deepEqual(at(2011), ["Houston", false, "note blank"]);
  assert.deepEqual(at(2012), ["Houston", false, "note draft"]);
  assert.deepEqual(at(2013), ["Houston", false, "note test"]);
  assert.deepEqual(at(2014), ["Houston", true, "note online"]);
  assert.deepEqual(at(2015), ["Houston", true, "note flag"]);
  await db.prepare("DELETE FROM trail_meeting WHERE note LIKE 'note %'").run();
});

test("the admin sees only the trail's own rows", async () => {
  assert.equal((await da.trail.getPage({ stored: true })).meetings.length, 2);
});
