import { test } from "node:test";
import assert from "node:assert/strict";
import { programHrefs } from "../app/lib/trail";
import trail from "../app/lib/trail-data.json";

test("a meeting with a built program links to it, others to the archived PDF", () => {
  const hrefs = programHrefs(
    [{ slug: "fall-2024" }],
    [{ slug: "fall-2024-program" }, { slug: "spring-2016-program" }],
  );
  assert.equal(hrefs["fall-2024-program"], "/meetings/fall-2024/program");
  assert.equal(hrefs["spring-2016-program"], "/archive/programs/spring-2016-program");
  assert.equal(hrefs["fall-1999-program"], undefined);
});

test("the timeline covers every meeting from Fall 1941 to Spring 2026 once", () => {
  const keys = trail.timeline.map((m) => `${m.season}-${m.year}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(keys.length, 170);
  assert.equal(keys[0], "spring-2026");
  assert.equal(keys.at(-1), "fall-1941");
});

test("host cities merge a trailing state, skip no-meeting years, and all have a map point", async () => {
  const { hostCities, dotRadius } = await import("../app/lib/trail");
  const geo = (await import("../app/lib/trail-geo.json")).default;
  const cities = hostCities(trail.timeline);
  assert.ok(cities.some((c) => c.city === "New Orleans"));
  assert.equal(cities.find((c) => c.city === "Austin")?.years.length, 24);
  for (const { city } of cities) {
    assert.ok(
      city in geo.cities,
      `${city} has no latitude and longitude in app/lib/trail-geo.json, so it would not show on the map`,
    );
  }
  assert.equal(dotRadius(1), 13);
  assert.equal(dotRadius(1000), 30);
});

test("a projected city lands where the presentation map put it, and a new city lands inside the map", async () => {
  const { projectCity } = await import("../app/lib/trail");
  const geo = (await import("../app/lib/trail-geo.json")).default;
  const [x, y] = projectCity(30.2672, -97.7431, geo.projection.affine); // Austin
  assert.ok(Math.abs(x - 707.3) < 3 && Math.abs(y - 513.6) < 3, `Austin at ${x}, ${y}`);
  const [lx, ly] = projectCity(33.9, -98.5, geo.projection.affine); // Wichita Falls, not yet a host
  assert.ok(lx > 0 && lx < 1100 && ly > 0 && ly < 920);
});
