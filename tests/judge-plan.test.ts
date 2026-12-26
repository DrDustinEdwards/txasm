import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type EntryFacts,
  type JudgeFacts,
  planAssignments,
} from "../app/lib/data-access/judging-model";

// The plan that spreads judges over presentations and reviewers over abstracts, checked against every arrangement.
const judge = (userId: string): JudgeFacts => ({
  userId,
  identity: { emails: new Set(), names: new Set(), personIds: new Set() },
  institutions: [],
});
const entry = (id: string): EntryFacts => ({
  id,
  submitterId: "",
  mentorEmail: null,
  authors: [],
  presenterInstitutions: [],
});

/** The most seats any arrangement fills, and the lightest that its busiest judge can then be, by trying them all. */
function best(open: string[][], perEntry: number, most: number) {
  const found = { filled: 0, busiest: 0 };
  const visit = (
    at: number,
    from: number,
    left: number,
    load: Map<string, number>,
    filled: number,
  ) => {
    if (at === open.length) {
      const busiest = Math.max(0, ...load.values());
      if (filled > found.filled || (filled === found.filled && busiest < found.busiest)) {
        Object.assign(found, { filled, busiest });
      }
      return;
    }
    visit(at + 1, 0, perEntry, load, filled);
    if (left === 0) return;
    for (let i = from; i < open[at].length; i += 1) {
      const held = load.get(open[at][i]) ?? 0;
      if (held >= most) continue;
      const next = new Map(load).set(open[at][i], held + 1);
      visit(at, i + 1, left - 1, next, filled + 1);
    }
  };
  visit(0, 0, perEntry, new Map(), 0);
  return found;
}

test("the plan fills as many places as any arrangement can, as evenly as any can", () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 300; run += 1) {
    const judges = Array.from({ length: 2 + random(3) }, (_, i) => `j${i}`);
    const entries = Array.from({ length: 1 + random(4) }, (_, i) => `e${i}`);
    const declared = new Set(
      entries.flatMap((e) => judges.filter(() => random(3) === 0).map((j) => `${e} ${j}`)),
    );
    const perEntry = 1 + random(3);
    const most = random(2) ? 1 + random(3) : undefined;
    const plan = planAssignments({
      entries: entries.map(entry),
      judges: judges.map(judge),
      existing: [],
      declared,
      perEntry,
      most,
    });
    const pairs = plan.map((p) => `${p.abstractId} ${p.judgeId}`);
    assert.equal(new Set(pairs).size, pairs.length);
    assert.ok(!pairs.some((pair) => declared.has(pair)));
    const load = judges.map((j) => plan.filter((p) => p.judgeId === j).length);
    const open = entries.map((e) => judges.filter((j) => !declared.has(`${e} ${j}`)));
    assert.deepEqual(
      { filled: plan.length, busiest: Math.max(...load) },
      best(open, perEntry, most ?? Infinity),
      `run ${run}`,
    );
  }
});

test("a whole meeting is planned quickly", () => {
  const started = performance.now();
  const plan = planAssignments({
    entries: Array.from({ length: 400 }, (_, i) => entry(`e${i}`)),
    judges: Array.from({ length: 60 }, (_, i) => judge(`j${i}`)),
    existing: [],
    declared: new Set(),
    perEntry: 3,
  });
  assert.equal(plan.length, 1200);
  assert.ok(performance.now() - started < 5000);
});
