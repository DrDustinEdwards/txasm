import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeCoverage } from "../app/lib/judge-coverage";
import { MIN_JUDGES } from "../app/lib/data-access/judging-model";

const entry = (id: string, code: string | null, judges: [string, boolean][], own = false) => ({
  id,
  code,
  presenter: `Presenter ${id}`,
  own,
  seats: judges.length,
  judges: judges.map(([judgeId, scored]) => ({ judgeId, scored })),
});
const judges = [
  { userId: "j2", name: "Zed", email: "z@example.org" },
  { userId: "j1", name: "Amy", email: "a@example.org" },
  { userId: "j3", name: null, email: "m@example.org" },
];

test("no entries or no judges draws nothing", () => {
  assert.equal(judgeCoverage([], judges), null);
  assert.equal(judgeCoverage([entry("1", "G1", [])], []), null);
});

test("judges are listed by name, the address standing in for a missing name", () => {
  const c = judgeCoverage([entry("1", "G1", [])], judges)!;
  assert.deepEqual(
    c.judges.map((j) => j.name),
    ["Amy", "m@example.org", "Zed"],
  );
});

test("entries with the fewest judges come first and say how many more they need", () => {
  const c = judgeCoverage(
    [
      entry("a", "G2", [
        ["j1", true],
        ["j2", false],
        ["j3", false],
      ]),
      entry("b", "G10", [["j1", false]]),
      entry("c", "G3", []),
    ],
    judges,
  )!;
  assert.deepEqual(
    c.rows.map((r) => [r.label, r.seated, r.needs]),
    [
      ["G3 Presenter c", 0, MIN_JUDGES],
      ["G10 Presenter b", 1, MIN_JUDGES - 1],
      ["G2 Presenter a", 3, 0],
    ],
  );
  assert.equal(c.short, 2);
  assert.deepEqual(c.rows[2]!.cells, { j1: "scored", j2: "waiting", j3: "waiting" });
});

test("a chair's own entry is left out and counted, not shown as short of judges", () => {
  const c = judgeCoverage([entry("a", "G1", [], true), entry("b", "G2", [["j1", true]])], judges)!;
  assert.equal(c.rows.length, 1);
  assert.equal(c.hiddenOwn, 1);
  assert.equal(judgeCoverage([entry("a", "G1", [], true)], judges), null);
});

test("a seat that does not count leaves the entry short", () => {
  const former = { ...entry("a", "G1", [["j1", false]]), seats: 0 };
  assert.equal(judgeCoverage([former], judges)!.rows[0]!.needs, MIN_JUDGES);
});

test("codes sort in number order among entries with as many judges", () => {
  const c = judgeCoverage([entry("a", "G10", []), entry("b", "G2", [])], judges)!;
  assert.deepEqual(
    c.rows.map((r) => r.id),
    ["b", "a"],
  );
});
