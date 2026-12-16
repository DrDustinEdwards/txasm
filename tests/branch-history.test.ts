import { test } from "node:test";
import assert from "node:assert/strict";
import { MILESTONES, STORY } from "../app/lib/branch-history";

// The History page's story and timeline are printed facts, each naming the document it comes from.
test("the timeline runs oldest first and every line names a source on this site", () => {
  const years = MILESTONES.map((m) => m.year);
  assert.deepEqual(
    years,
    [...years].sort((a, b) => a - b),
  );
  for (const line of [...MILESTONES, ...STORY]) {
    const { href, title } = line.source;
    assert.match(href, /^\/(archives|newsletters)\/[a-z0-9-]+$/);
    assert.notEqual(title, "");
  }
  assert.equal(new Set(STORY.map((s) => s.id)).size, STORY.length);
});
