import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dotRadius,
  mapPoint,
  meetingHrefs,
  meetingLabel,
  projectCity,
  summarizeTrail,
} from "../app/lib/trail";
import geo from "../app/lib/trail-geo.json";

const affine = geo.projection.affine;

test("a meeting links to its built program, else its program PDF, else its abstract book", () => {
  const hrefs = meetingHrefs(
    [{ slug: "fall-2024" }],
    [{ slug: "fall-2024-program" }, { slug: "spring-2016-program" }],
    [{ slug: "spring-2016-abstract-book" }, { slug: "fall-1999-abstract-book" }],
  );
  assert.equal(hrefs["fall-2024"], "/meetings/fall-2024/program");
  assert.equal(hrefs["spring-2016"], "/archive/programs/spring-2016-program");
  assert.equal(hrefs["fall-1999"], "/archive/abstract-books/fall-1999-abstract-book");
  assert.equal(hrefs["fall-1950"], undefined);
});

test("dot area grows with the meetings a city has hosted and stops at the cap", () => {
  assert.equal(dotRadius(1), 13);
  assert.equal(dotRadius(1000), 30);
});

test("a projected city lands where the presentation map put it", () => {
  const [x, y] = projectCity(30.2672, -97.7431, affine); // Austin
  assert.ok(Math.abs(x - 707.3) < 3 && Math.abs(y - 513.6) < 3, `Austin at ${x}, ${y}`);
});

test("a new city lands inside the map, and a place beyond it is pinned to the edge and says so", () => {
  const wichita = mapPoint(33.9, -98.5, affine);
  assert.equal(wichita.offMap, false);
  assert.ok(wichita.x > 0 && wichita.x < 1100 && wichita.y > 0 && wichita.y < 920);
  const orleans = mapPoint(29.9511, -90.0715, affine);
  assert.equal(orleans.offMap, true);
  assert.equal(orleans.x, 1085);
  assert.equal(mapPoint(25.6866, -100.3161, affine).offMap, false); // Monterrey
});

test("a meeting is named year first", () => {
  assert.equal(meetingLabel({ year: 2008, season: "fall" }), "2008 Fall");
});

test("the trail summary counts meetings held, host cities and the first year, and skips years with no meeting", () => {
  assert.equal(summarizeTrail([]), null);
  assert.deepEqual(
    summarizeTrail([
      { year: 1941, cityId: "a", noMeeting: false },
      { year: 1942, cityId: "a", noMeeting: false },
      { year: 1943, cityId: null, noMeeting: true },
      { year: 2024, cityId: "b", noMeeting: false },
    ]),
    { meetings: 3, cities: 2, firstYear: 1941 },
  );
});
