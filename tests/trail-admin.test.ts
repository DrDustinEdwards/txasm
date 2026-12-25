import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { AlreadyExistsError, ForbiddenError, ValidationError } from "../app/lib/data-access/core";
import { mapPoint } from "../app/lib/trail";
import geo from "../app/lib/trail-geo.json";
import { openTestData } from "./d1";
import { MIGRATED_TRAIL } from "./migrated-content";

// The Trail lives in D1 (trail_city, trail_meeting; migration 0045 loads the live page's meetings and cities, counted in
// migrated-content.ts).
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const reader: Actor = { userId: "u-reader", grants: [] } as Actor;

before(async () => {
  ({ mf, da } = await openTestData());
});

after(() => mf.dispose());

test("the migration carries over every meeting and city, newest first, with Austin's count", async () => {
  const page = await da.trail.getPage();
  assert.equal(page.meetings.length, MIGRATED_TRAIL.meetings);
  assert.equal(page.cities.length, MIGRATED_TRAIL.cities);
  assert.deepEqual(
    [page.meetings[0]!.year, page.meetings[0]!.season],
    [MIGRATED_TRAIL.newest.year, MIGRATED_TRAIL.newest.season],
  );
  assert.equal(page.meetings.at(-1)!.year, MIGRATED_TRAIL.oldestYear);
  assert.equal(
    page.cities.find((c) => c.name === "Austin")!.meetings.length,
    MIGRATED_TRAIL.austinMeetings,
  );
  const orleans = page.cities.find((c) => c.name === "New Orleans")!;
  assert.equal(orleans.label, "New Orleans, LA");
  assert.equal(page.meetings.filter((m) => m.note).length, MIGRATED_TRAIL.notes);
});

test("every host city but New Orleans lands inside the map", async () => {
  const { cities } = await da.trail.getPage();
  for (const c of cities) {
    const p = mapPoint(c.latitude, c.longitude, geo.projection.affine);
    assert.equal(p.offMap, c.name === "New Orleans", `${c.name} off the map: ${p.offMap}`);
  }
});

test("only an admin changes the Trail", async () => {
  await assert.rejects(
    da.trail.createCity(reader, { name: "Nowhere", latitude: 30, longitude: -97 }),
    ForbiddenError,
  );
  await assert.rejects(
    da.trail.createMeeting(reader, { year: 2027, season: "spring" }),
    ForbiddenError,
  );
});

test("a new city and meeting appear on the page, and bad input is refused", async () => {
  const city = await da.trail.createCity(admin, {
    name: "Wichita Falls",
    latitude: 33.9137,
    longitude: -98.4934,
  });
  await assert.rejects(
    da.trail.createCity(admin, { name: "Wichita Falls", latitude: 33.9, longitude: -98.5 }),
    { name: "AlreadyExistsError", message: "A city with this name is already on the Trail." },
  );
  await assert.rejects(
    da.trail.createCity(admin, { name: "Bad", latitude: 133, longitude: -98.5 }),
    ValidationError,
  );
  await da.trail.createMeeting(admin, { year: 2027, season: "fall", cityId: city.id });
  await assert.rejects(da.trail.createMeeting(admin, { year: 2027, season: "fall" }), {
    name: "AlreadyExistsError",
    message: "The Trail already has a meeting for this season and year.",
  });
  await assert.rejects(
    da.trail.createMeeting(admin, { year: 1900, season: "fall" }),
    ValidationError,
  );
  const page = await da.trail.getPage();
  assert.equal(page.meetings[0]!.place, "Wichita Falls");
  assert.equal(page.cities.length, 29);
});

test("a city that still hosts a meeting cannot be removed, and a no-meeting year drops its city", async () => {
  const page = await da.trail.getPage();
  const city = page.cities.find((c) => c.name === "Wichita Falls")!;
  await assert.rejects(da.trail.removeCity(admin, city.id), ValidationError);
  const meeting = page.meetings.find((m) => m.year === 2027)!;
  const updated = await da.trail.updateMeeting(admin, meeting.id, {
    year: 2027,
    season: "fall",
    cityId: city.id,
    noMeeting: true,
  });
  assert.equal(updated.cityId, null);
  await da.trail.removeCity(admin, city.id);
  await da.trail.removeMeeting(admin, meeting.id);
  assert.equal((await da.trail.getPage()).cities.length, MIGRATED_TRAIL.cities);
});

test("a note link must be a web address that can be read, so a bad one cannot reach the page", async () => {
  for (const noteHref of ["http://", "https://a b", "ftp://example.com", "javascript:alert(1)"]) {
    await assert.rejects(
      da.trail.createMeeting(admin, { year: 2090, season: "spring", note: "n", noteHref }),
      ValidationError,
      noteHref,
    );
  }
  await da.trail.createMeeting(admin, {
    year: 2090,
    season: "spring",
    note: "n",
    noteHref: "https://example.com/note",
  });
});

test("changing a city or a meeting to one that exists is a refusal, not a raw database error", async () => {
  const page = await da.trail.getPage();
  const [first, second] = page.cities;
  await assert.rejects(
    da.trail.updateCity(admin, second.id, {
      name: first.name,
      latitude: second.latitude,
      longitude: second.longitude,
    }),
    AlreadyExistsError,
  );
  // Saving a city under its own name is not a clash.
  await da.trail.updateCity(admin, second.id, {
    name: second.name,
    latitude: second.latitude,
    longitude: second.longitude,
  });
  const [a, b] = page.meetings;
  await assert.rejects(
    da.trail.updateMeeting(admin, b.id, { year: a.year, season: a.season }),
    AlreadyExistsError,
  );
});
