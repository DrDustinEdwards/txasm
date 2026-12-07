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
    assert.ok(city in geo.cities || city in geo.offMap, `${city} has no map point`);
  }
  assert.equal(dotRadius(1), 13);
  assert.equal(dotRadius(1000), 30);
});
