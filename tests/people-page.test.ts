import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { ForbiddenError } from "../app/lib/data-access/core";
import { openTestData } from "./d1";

// The People table pages, filters and sorts in SQL: the same address (q, show, sort, dir, page) as every admin list.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const nobody: Actor = { userId: "u-x", grants: [] } as Actor;
const ask = (over: Partial<Parameters<typeof da.people.page>[1]> = {}) =>
  da.people.page(admin, {
    q: "qzx",
    show: "all",
    sort: "name",
    dir: "asc",
    limit: 50,
    offset: 0,
    ...over,
  });

before(async () => {
  ({ mf, da } = await openTestData());
  for (const name of ["Cora Zeller", "Abe Yardley", "Mia Xu"]) {
    await da.branchOfficers.create(admin, {
      section: "past",
      role: "Treasurer",
      name,
      affiliation: name.startsWith("Mia") ? "Qzxrice University" : "Qzxtexas University",
    });
  }
  await da.people.linkOfficersAndAwardees(admin);
});

after(() => mf.dispose());

test("only someone with the People area may read the table", async () => {
  await assert.rejects(
    da.people.page(nobody, { q: "", show: "all", sort: "name", dir: "asc", limit: 5, offset: 0 }),
    ForbiddenError,
  );
});

test("sorts by surname either way and by institution", async () => {
  const names = async (over: Parameters<typeof ask>[0]) =>
    (await ask(over)).rows.map((row) => row.displayName);
  assert.deepEqual(await names({}), ["Mia Xu", "Abe Yardley", "Cora Zeller"]);
  assert.deepEqual(await names({ dir: "desc" }), ["Cora Zeller", "Abe Yardley", "Mia Xu"]);
  assert.equal((await names({ sort: "institution" }))[0], "Mia Xu");
});

test("searches, pages and counts each filter with the search kept", async () => {
  const found = await ask({ q: "qzxrice" });
  assert.deepEqual(
    found.rows.map((row) => row.displayName),
    ["Mia Xu"],
  );
  assert.equal(found.total, 1);
  assert.equal(found.counts.all, 1);
  const paged = await ask({ limit: 2, offset: 2 });
  assert.equal(paged.rows.length, 1);
  assert.equal(paged.total, 3);
});

test("the filters split people by hidden and by having no email", async () => {
  const all = await ask();
  assert.equal(all.counts.hidden, 0);
  assert.equal(all.counts["no-email"], 3);
  const none = await ask({ show: "no-email" });
  assert.equal(none.total, 3);
  assert.equal((await ask({ show: "hidden" })).rows.length, 0);
});
