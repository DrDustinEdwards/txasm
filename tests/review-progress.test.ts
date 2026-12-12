import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IN,
  MAX_REVIEWERS,
  reviewerProgress,
  reviewProgress,
  WAITING,
} from "../app/lib/review-progress";

const line = (id: string, name: string | null, sent: boolean) => ({
  reviewerId: id,
  reviewerName: name,
  reviewerEmail: `${id}@example.org`,
  reviewSubmitted: sent,
});

test("no assignments draws nothing", () => {
  assert.equal(reviewProgress([]), null);
});

test("reviewers are counted apart, the one with the most waiting first, then by name; no name falls back to the address", () => {
  const rows = reviewerProgress([
    line("a", "Ana", true),
    line("a", "Ana", true),
    line("b", "Ben", false),
    line("b", "Ben", false),
    line("b", "Ben", true),
    line("c", null, false),
    line("d", "Dee", true),
  ]);
  assert.deepEqual(
    rows.map((r) => [r.name, r.assigned, r.submitted]),
    [
      ["Ben", 3, 1],
      ["c@example.org", 1, 0],
      ["Ana", 2, 2],
      ["Dee", 1, 1],
    ],
  );
});

test("one reviewer gets the meter's words but no chart", () => {
  const p = reviewProgress([line("a", "Ana", true), line("a", "Ana", false)])!;
  assert.equal(p.summary, "1 of 2 reviews in.");
  assert.equal(p.chart, null);
});

test("the finding names who has the most waiting, from the same numbers the bars draw", () => {
  const p = reviewProgress([
    line("a", "Ana", true),
    line("b", "Ben", false),
    line("b", "Ben", false),
  ])!;
  assert.equal(
    p.chart!.finding,
    "1 of 3 reviews in. 2 reviewers. Ben has the most waiting, 2 of 2.",
  );
  assert.deepEqual(p.chart!.options.xDomain, ["Ben", "Ana"]);
  assert.deepEqual(p.chart!.options.data.slice(0, 2), [
    { reviewer: "Ben", state: IN, count: 0 },
    { reviewer: "Ben", state: WAITING, count: 2 },
  ]);
});

test("when every review is in it says so, and a long list is cut to the ones with the most waiting", () => {
  const done = reviewProgress([line("a", "Ana", true), line("b", "Ben", true)])!;
  assert.match(done.chart!.finding, /Every assigned review is in\./);
  const many = Array.from({ length: MAX_REVIEWERS + 5 }, (_, i) =>
    line(`r${i}`, `R${String(i).padStart(2, "0")}`, i > 4),
  );
  const cut = reviewProgress(many)!;
  assert.equal(cut.chart!.options.xDomain!.length, MAX_REVIEWERS);
  assert.match(cut.chart!.finding, /The 30 with the most waiting are shown\./);
});
