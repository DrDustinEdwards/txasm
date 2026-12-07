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
