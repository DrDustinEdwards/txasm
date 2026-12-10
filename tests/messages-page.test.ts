import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError } from "../app/lib/data-access";
import { insertUser, openTestData } from "./d1";

// The Messages table pages, filters, searches and sorts in SQL, and marks ticked messages handled together.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const visitor: Actor = { userId: "u-visitor", grants: [] } as Actor;
const ids: string[] = [];
const ask = (over: Partial<Parameters<typeof da.contactMessages.page>[1]> = {}) =>
  da.contactMessages.page(admin, {
    q: "kzq",
    show: "all",
    sort: "received",
    dir: "desc",
    limit: 50,
    offset: 0,
    ...over,
  });

before(async () => {
  ({ mf, da } = await openTestData());
  await insertUser((await mf.getD1Database("DB")) as never, "u-admin").run();
  for (const name of ["Cora", "Abe", "Mia"]) {
    const row = await da.contactMessages.submit({
      name: `${name} Kzq`,
      email: `${name.toLowerCase()}@example.org`,
      message: name === "Mia" ? "Where is the venue? kzq" : "Question about fees kzq",
    });
    ids.push(row.id);
  }
});

after(() => mf.dispose());

test("only the Messages area reads the table", async () => {
  await assert.rejects(
    da.contactMessages.page(visitor, {
      q: "",
      show: "all",
      sort: "received",
      dir: "desc",
      limit: 5,
      offset: 0,
    }),
    ForbiddenError,
  );
});

test("sorts by sender, searches the message and pages", async () => {
  assert.deepEqual(
    (await ask({ sort: "from", dir: "asc" })).rows.map((row) => row.name),
    ["Abe Kzq", "Cora Kzq", "Mia Kzq"],
  );
  assert.deepEqual(
    (await ask({ q: "venue" })).rows.map((row) => row.name),
    ["Mia Kzq"],
  );
  const paged = await ask({ limit: 2, offset: 2 });
  assert.equal(paged.rows.length, 1);
  assert.equal(paged.total, 3);
});

test("marks ticked messages handled and counts each filter", async () => {
  assert.equal(await da.contactMessages.markManyHandled(admin, [ids[0]!, ids[1]!]), 2);
  assert.equal(await da.contactMessages.markManyHandled(admin, [ids[0]!]), 0);
  const waiting = await ask({ show: "waiting" });
  assert.equal(waiting.total, 1);
  assert.deepEqual(waiting.counts, { all: 3, waiting: 1, handled: 2 });
  await assert.rejects(da.contactMessages.markManyHandled(visitor, ids), ForbiddenError);
});
