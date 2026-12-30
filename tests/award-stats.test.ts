import { after, test } from "node:test";
import assert from "node:assert/strict";
import { AlreadyExistsError, type Actor } from "../app/lib/data-access";
import { yearRange } from "../app/lib/year-range";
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
  assert.equal(yearRange("1999", "2004"), "1999–2004");
  assert.equal(yearRange("2011-2012", "2026-2027"), "2011–2012 to 2026–2027");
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

test("a year's winners are listed by place, and a school year is found however it is written", async () => {
  const { da } = await open;
  const award = await da.awards.create(admin, { name: "Places", slug: "places", sortOrder: 7 });
  for (const [placement, personName, year] of [
    ["2nd", "Amy Second", "2025-26"],
    ["1st", "Zed First", "2025-26"],
    ["1st", "Long Form", "2025-2026"],
    ["1st", "Other Year", "2025"],
    ["1st", "Century Short", "1999-00"],
    ["1st", "Century Long", "1999-2000"],
  ])
    await da.awardRecipients.create(admin, { awardId: award.id, year, personName, placement });
  const { years } = await da.awards.getBySlug("places");
  assert.deepEqual(
    years[0]?.categories[0]?.recipients.map((r) => r.personName),
    ["Zed First", "Amy Second"],
  );
  const found = async (year: string, q = "") =>
    (await da.awardRecipients.search(q, { year, awardSlug: "places" })).results
      .map((r) => r.personName)
      .sort();
  const season = ["Amy Second", "Long Form", "Zed First"];
  for (const typed of ["2025-26", "2025–26", "2025-2026", "2025–2026"])
    assert.deepEqual(await found(typed), season, typed);
  assert.deepEqual(await found("2025"), ["Other Year"]);
  for (const typed of ["1999-00", "1999-2000"])
    assert.deepEqual(await found(typed), ["Century Long", "Century Short"], typed);
  assert.deepEqual(await found("", "2025–26"), ["Amy Second", "Zed First"]);
});

test("a blank slug is made from the name when an award is edited, as when it is added", async () => {
  const { da } = await open;
  const award = await da.awards.create(admin, { name: "Blank", slug: "old-slug", sortOrder: 8 });
  const saved = await da.awards.update(admin, award.id, { name: "Blank Slug Award", slug: "" });
  assert.equal(saved?.slug, "blank-slug-award");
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
