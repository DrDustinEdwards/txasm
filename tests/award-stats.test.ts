import { after, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AlreadyExistsError, type Actor } from "../app/lib/data-access";
import { yearRange } from "../app/lib/award-format";
import { openTestData } from "./d1";

// The public awards index shows each award with its recipient count and span of years.
const admin = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const open = openTestData();

after(async () => (await open).mf.dispose());

test("listWithStats counts recipients and gives the first and last year, and an empty award has none", async () => {
  const { da } = await open;
  const full = await da.awards.create(admin, { name: "Full", slug: "full", sortOrder: 1 });
  await da.awards.create(admin, { name: "Empty", slug: "empty", sortOrder: 2 });
  for (const [index, year] of ["1999", "2004", "2004"].entries()) {
    await da.awardRecipients.create(admin, { awardId: full.id, year, personName: `P ${index}` });
  }
  const list = await da.awards.listWithStats();
  const byName = new Map(list.map((a) => [a.name, a]));
  assert.equal(byName.get("Full")?.recipientCount, 3);
  assert.equal(byName.get("Full")?.firstYear, "1999");
  assert.equal(byName.get("Full")?.lastYear, "2004");
  assert.equal(byName.get("Empty")?.recipientCount, 0);
  assert.equal(byName.get("Empty")?.firstYear, null);
});

test("year labels read as ranges", () => {
  assert.equal(yearRange("1999", "2004"), "1999 to 2004");
  assert.equal(yearRange("2004", "2004"), "2004");
  assert.equal(yearRange(null, null), "");
});

test("an award's years come back newest first, whatever sort order each row holds", async () => {
  const { da } = await open;
  const award = await da.awards.create(admin, { name: "Years", slug: "years", sortOrder: 3 });
  for (const [year, personName] of [
    ["2019", "Zed Qa"],
    ["2010", "Amy Qb"],
    ["2021", "Mia Qc"],
    ["2005", "Bob Qd"],
    ["2023-24", "Cat Qe"],
  ]) {
    await da.awardRecipients.create(admin, { awardId: award.id, year, personName });
  }
  const { years } = await da.awards.getBySlug("years");
  assert.deepEqual(
    years.map((y) => y.year),
    ["2023-24", "2021", "2019", "2010", "2005"],
  );
});

test("a new award counts as a student award until an admin says otherwise", async () => {
  const { da } = await open;
  const made = await da.awards.create(admin, { name: "Fresh", slug: "fresh", sortOrder: 4 });
  assert.equal(made.forStudents, true);
  const open2 = await da.awards.create(admin, {
    name: "Staff",
    slug: "staff",
    sortOrder: 5,
    forStudents: false,
  });
  assert.equal(open2.forStudents, false);
});

test("migration 0071 flags the student awards by slug and no other", async () => {
  const { mf } = await open;
  const db = await mf.getD1Database("DB");
  const slugs = [
    "s-e-sulkin-award",
    "samuel-kaplan-award",
    "graduate-student-award",
    "faculty-mentor-award",
    "thomas-s-matney-award",
  ];
  await db.batch(
    slugs.map((slug, i) =>
      db
        .prepare(
          "INSERT INTO award (id, slug, name, sort_order, for_students, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 1, 1)",
        )
        .bind(`aw-${i}`, slug, slug, 90 + i),
    ),
  );
  const file = readFileSync(
    new URL("../drizzle/0071_student_awards_flagged.sql", import.meta.url),
    "utf8",
  )
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n");
  await db.prepare(file.trim().replace(/;$/, "")).run();
  const flagged = await db
    .prepare("SELECT slug, for_students FROM award WHERE id LIKE 'aw-%' ORDER BY slug")
    .all<{ slug: string; for_students: number }>();
  assert.deepEqual(
    flagged.results.map((r: { slug: string; for_students: number }) => [r.slug, r.for_students]),
    [
      ["faculty-mentor-award", 0],
      ["graduate-student-award", 1],
      ["s-e-sulkin-award", 1],
      ["samuel-kaplan-award", 1],
      ["thomas-s-matney-award", 0],
    ],
  );
});

test("the same winner is one row for a year even when the name starts with an accented capital", async () => {
  const { da } = await open;
  const award = await da.awards.create(admin, { name: "Twins", slug: "twins", sortOrder: 6 });
  const input = { awardId: award.id, year: "2020", personName: "Álvaro Qtwin" };
  await da.awardRecipients.create(admin, input);
  await assert.rejects(
    da.awardRecipients.create(admin, { ...input, personName: "ÁLVARO QTWIN" }),
    AlreadyExistsError,
  );
});
