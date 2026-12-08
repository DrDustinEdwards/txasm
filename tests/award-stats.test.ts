import { after, test } from "node:test";
import assert from "node:assert/strict";
import type { Actor } from "../app/lib/data-access";
import { decadeOf, yearRange } from "../app/lib/award-format";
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

test("year labels read as ranges and decades", () => {
  assert.equal(yearRange("1999", "2004"), "1999 to 2004");
  assert.equal(yearRange("2004", "2004"), "2004");
  assert.equal(yearRange(null, null), "");
  assert.equal(decadeOf("2025-26"), "2020s");
  assert.equal(decadeOf("1981"), "1980s");
});
