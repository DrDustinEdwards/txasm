import { test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { openTestData } from "./d1";
import {
  clusterHits,
  dotRadius,
  mapPoint,
  meetingHrefs,
  meetingLabel,
  projectCity,
  summarizeTrail,
} from "../app/lib/trail";
import geo from "../app/lib/trail-geo.json";

const affine = geo.projection.affine;

// An archive file linked to no meeting, known by its season and year.
const archived = (
  slug: string,
  category: "program" | "abstract_book",
  season: "spring" | "fall",
  year: number,
) => ({ slug, category, editionSlug: null, season, year });

test("a meeting links to its built program, else its program PDF, else its abstract book", () => {
  const hrefs = meetingHrefs(
    [{ slug: "fall-2024", season: "fall", year: 2024 }],
    [
      archived("fall-2024-program", "program", "fall", 2024),
      archived("spring-2016-program", "program", "spring", 2016),
      archived("spring-2016-abstract-book", "abstract_book", "spring", 2016),
      archived("fall-1999-abstract-book", "abstract_book", "fall", 1999),
    ],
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

test("a meeting with no built program links to its archived PDF, else its abstracts page", () => {
  const editions = [
    { slug: "fall-2024", season: "fall", year: 2024, abstractCount: 90 },
    { slug: "fall-2010", season: "fall", year: 2010, abstractCount: 69 },
    { slug: "fall-2006", season: "fall", year: 2006, abstractCount: 58 },
    { slug: "spring-2001", season: "spring", year: 2001, abstractCount: 0 },
  ] as const;
  const hrefs = meetingHrefs(
    editions,
    [archived("fall-2010-program", "program", "fall", 2010)],
    new Set(["fall-2024"]),
  );
  assert.equal(hrefs["fall-2024"], "/meetings/fall-2024/program");
  assert.equal(hrefs["fall-2010"], "/archive/programs/fall-2010-program");
  assert.equal(hrefs["fall-2006"], "/meetings/fall-2006/abstracts");
  assert.equal(hrefs["spring-2001"], undefined);
});

test("only a public meeting with a session is listed as having a built program", async () => {
  const { mf, da } = await openTestData();
  try {
    const admin = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
    const built = await da.editions.create(admin, {
      name: "2031 Fall Meeting",
      season: "fall",
      year: 2031,
      status: "archived",
    });
    await da.editions.create(admin, {
      name: "2032 Fall Meeting",
      season: "fall",
      year: 2032,
      status: "archived",
    });
    await da.programSessions.create(admin, { editionId: built.id, title: "Opening" });
    assert.deepEqual(await da.programSessions.listSlugsWithProgram(), [built.slug]);
  } finally {
    await (mf as Miniflare).dispose();
  }
});

test("a draft meeting with a session is not listed as having a built program", async () => {
  const { mf, da } = await openTestData();
  try {
    const admin = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
    const draft = await da.editions.create(admin, {
      name: "2033 Fall Meeting",
      season: "fall",
      year: 2033,
      status: "draft",
    });
    await da.programSessions.create(admin, { editionId: draft.id, title: "Opening" });
    assert.deepEqual(await da.programSessions.listSlugsWithProgram(), []);
  } finally {
    await (mf as Miniflare).dispose();
  }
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

test("dots whose 24 px buttons would overlap share the button of the city with the most meetings", () => {
  const groups = clusterHits(
    [
      { id: "arlington", x: 100, y: 100, weight: 3 },
      { id: "dallas", x: 110, y: 108, weight: 9 },
      { id: "waco", x: 140, y: 100, weight: 4 },
      { id: "irving", x: 118, y: 160, weight: 1 },
    ],
    24,
  );
  assert.deepEqual([...groups.keys()], ["dallas", "waco", "irving"]);
  assert.deepEqual(groups.get("dallas"), ["arlington"]);
  assert.deepEqual(groups.get("waco"), []);
});
