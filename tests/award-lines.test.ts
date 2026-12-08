import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEntryLine } from "../scripts/award-lines";
import { openTestData } from "./d1";

// The awards importer's line reader: the mentor keyword starts a word, so a name that holds "pi" is not cut there.
test("a name with pi inside it is not split into a name and a mentor", () => {
  const cases: Array<[string, string, string | null, string | null]> = [
    [
      "1st Place - Luke Pickerill, University of Texas at Austin, Mentor: Gerald Palmer",
      "Luke Pickerill",
      "University of Texas at Austin",
      "Gerald Palmer",
    ],
    [
      "1st Brittany Shapiro, Texas A&M University Health Science Center, Mentor: Jon Skare",
      "Brittany Shapiro",
      "Texas A&M University Health Science Center",
      "Jon Skare",
    ],
    [
      "2nd Sara Ping, University of Texas at Dallas, Mentor: Kelli Palmer",
      "Sara Ping",
      "University of Texas at Dallas",
      "Kelli Palmer",
    ],
    [
      "1st John Pinard, Sam Houston State University, Mentor: Todd Primm",
      "John Pinard",
      "Sam Houston State University",
      "Todd Primm",
    ],
    ["Maria Tapia, Texas State University", "Maria Tapia", "Texas State University", null],
    [
      "Ana Lopez (Rice University) (Mentor: Pia Rossi)",
      "Ana Lopez",
      "Rice University",
      "Pia Rossi",
    ],
    [
      "Ravi Gupta, Baylor University, Advisor: Dana Pike",
      "Ravi Gupta",
      "Baylor University",
      "Dana Pike",
    ],
    ["Li Wei, UT Austin, PI: Hope Nguyen", "Li Wei", "UT Austin", "Hope Nguyen"],
    ["Pat Piper, Rice University", "Pat Piper", "Rice University", null],
  ];
  for (const [line, name, institution, mentor] of cases) {
    const parsed = parseEntryLine(line);
    assert.deepEqual(
      [parsed?.personName, parsed?.institution, parsed?.mentor],
      [name, institution, mentor],
      line,
    );
  }
});

test("no recipient in the seed data has a mentor that starts mid-word", () => {
  const data = JSON.parse(
    readFileSync(new URL("../scripts/seed-data/awards.json", import.meta.url), "utf8"),
  ) as {
    awards: Array<{ recipients?: Array<{ personName: string; mentor?: string | null }> }>;
  };
  const bad = data.awards.flatMap((a) =>
    (a.recipients ?? []).filter((r) => r.mentor && /^[a-z]/.test(r.mentor)),
  );
  assert.deepEqual(bad, []);
});

test("the reviewed SQL fixes the four live rows, nothing else, and its undo restores them", async () => {
  const { mf } = await openTestData();
  try {
    const db = await mf.getD1Database("DB");
    const wrong = [
      [
        "sarah-a-mcintire-award",
        "2016",
        "Luke",
        "ckerill, University of Texas at Austin, Mentor: Gerald Palmer",
      ],
      [
        "o-b-williams-award",
        "2023",
        "Brittany Sha",
        "ro, Texas A&M University Health Science Center, Mentor: Jon Skare",
      ],
      [
        "joan-abramowitz-award",
        "2016",
        "Sara",
        "ng, University of Texas at Dallas, Mentor: Kelli Palmer",
      ],
      [
        "joan-abramowitz-award",
        "2014",
        "John",
        "nard, Sam Houston State University, Mentor: Todd Primm",
      ],
    ];
    const slugs = [...new Set(wrong.map((w) => w[0]))];
    await db.batch([
      db.prepare(
        "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p1', 'Luke', 1, 1)",
      ),
      ...slugs.map((slug) =>
        db
          .prepare(
            "INSERT INTO award (id, slug, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)",
          )
          .bind(`aw-${slug}`, slug, slug),
      ),
      ...wrong.map(([slug, year, name, mentor], i) =>
        db
          .prepare(
            "INSERT INTO award_recipient (id, award_id, year, person_name, mentor, person_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1)",
          )
          .bind(`r${i}`, `aw-${slug}`, year, name, mentor, i === 0 ? "p1" : null),
      ),
      db.prepare(
        "INSERT INTO award_recipient (id, award_id, year, person_name, mentor, created_at, updated_at) VALUES ('ok', 'aw-joan-abramowitz-award', '2016', 'Sara Lee', 'Pat Roe', 1, 1)",
      ),
    ]);
    const run = async (file: string) => {
      const sql = readFileSync(new URL(`../scripts/${file}`, import.meta.url), "utf8")
        .split("\n")
        .filter((l) => !l.startsWith("--"))
        .join("\n");
      for (const s of sql.split(/;\s*\n/).filter((x) => x.trim())) await db.prepare(s).run();
    };
    const rows = async () =>
      (
        await db
          .prepare(
            "SELECT id, person_name n, institution i, mentor m, person_id p FROM award_recipient ORDER BY id",
          )
          .all<Record<string, unknown>>()
      ).results;

    const before = await rows();
    await run("fix-award-recipients-2026-12-08.sql");
    await run("fix-award-recipients-2026-12-08.sql");
    const after = await rows();
    assert.deepEqual(
      after.map((r: Record<string, unknown>) => [r.n, r.i, r.m, r.p]),
      [
        ["Sara Lee", null, "Pat Roe", null],
        ["Luke Pickerill", "University of Texas at Austin", "Gerald Palmer", null],
        ["Brittany Shapiro", "Texas A&M University Health Science Center", "Jon Skare", null],
        ["Sara Ping", "University of Texas at Dallas", "Kelli Palmer", null],
        ["John Pinard", "Sam Houston State University", "Todd Primm", null],
      ],
    );
    await run("fix-award-recipients-2026-12-08-undo.sql");
    assert.deepEqual(await rows(), before);
  } finally {
    await mf.dispose();
  }
});
