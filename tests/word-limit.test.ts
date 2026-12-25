import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import { getDataAccess } from "../app/lib/data-access";
import { DEFAULT_WORD_LIMIT } from "../app/lib/vocab";
import { applyMigrations } from "./d1";
import { storageOnly } from "./miniflare-options";

// The submit page tells authors the body's word limit: the meeting's own, else the default.
let mf: Miniflare;
let dataAccess: ReturnType<typeof getDataAccess>;

before(async () => {
  mf = new Miniflare(storageOnly(["DB"]));
  const db = await mf.getD1Database("DB");
  await applyMigrations(db);
  await db.batch([
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, abstract_word_limit, created_at, updated_at) VALUES ('ed-own', 'spring-2030', 'Own limit', 'spring', 2030, 'draft', 180, 1, 1), ('ed-default', 'fall-2030', 'Default limit', 'fall', 2030, 'draft', NULL, 1, 1)",
    ),
  ]);
  dataAccess = getDataAccess({ DB: db } as unknown as Env);
});

after(async () => {
  await mf.dispose();
});

test("a meeting's own word limit wins, else the one in Settings, else the default", async () => {
  assert.equal(await dataAccess.abstracts.wordLimit("ed-own"), 180);
  assert.equal(await dataAccess.abstracts.wordLimit("ed-default"), DEFAULT_WORD_LIMIT);
  await dataAccess.settings.update(
    { userId: "u-admin", grants: [{ role: "admin", editionId: null }] },
    { defaultAbstractWordLimit: 275 },
  );
  assert.equal(await dataAccess.abstracts.wordLimit("ed-default"), 275);
  assert.equal(await dataAccess.abstracts.wordLimit("ed-own"), 180);
});
