import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../app/db/schema";
import { clampSearchTerm } from "../app/lib/data-access/core";
import { createCarrelMedia } from "../app/lib/data-access/media";
import { openTestData } from "./d1";

// The media library's twin lookups, and the cut every LIKE search makes to its typed term.
let mf: Miniflare;
let library: ReturnType<typeof createCarrelMedia>["library"];

before(async () => {
  ({ mf } = await openTestData());
  const d1 = await mf.getD1Database("DB");
  const row = (key: string, sha256: string, uploadedAt: number) =>
    d1
      .prepare(
        "INSERT INTO media (key, content_type, bytes, sha256, uploaded_at, updated_at) VALUES (?, 'image/png', 1, ?, ?, ?)",
      )
      .bind(key, sha256, uploadedAt, uploadedAt);
  await d1.batch([
    row("media/a.png", "", 1),
    row("media/b.png", "", 2),
    row("media/c.png", "abc", 3),
    row("media/d.png", "abc", 4),
  ]);
  library = createCarrelMedia(drizzle(d1, { schema })).library;
});

after(() => mf.dispose());

test("two files with no hash recorded are not each other's twin", async () => {
  assert.deepEqual(await library.twins("", "media/a.png", 10), []);
  assert.equal(await library.byHash(""), null);
});

test("files with the same hash are twins, and byHash finds the oldest", async () => {
  const twins = await library.twins("abc", "media/c.png", 10);
  assert.deepEqual(
    twins.map((t) => t.key),
    ["media/d.png"],
  );
  assert.equal((await library.byHash("abc"))?.key, "media/c.png");
});

test("a search term is cut to 16 units without splitting a surrogate pair", () => {
  assert.equal(clampSearchTerm("  abcdefghijklmnopqrstuvwxyz  "), "abcdefghijklmnop");
  // 15 letters and an emoji: the emoji's first half would be unit 16, so it goes whole.
  const term = clampSearchTerm(`${"a".repeat(15)}\u{1F9A0}`);
  assert.equal(term, "a".repeat(15));
  assert.ok(!/[\ud800-\udbff]$/.test(term));
  // 14 letters and an emoji fit in 16 units, so the pair is kept.
  assert.equal(clampSearchTerm(`${"a".repeat(14)}\u{1F9A0}`), `${"a".repeat(14)}\u{1F9A0}`);
});
