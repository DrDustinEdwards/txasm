import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import { getDataAccess } from "../app/lib/data-access";
import { applyMigrations } from "./d1";

// The feed dates a document by its meeting, so fifty PDFs added in one import are not all "published" that day.
let mf: Miniflare;
let da: ReturnType<typeof getDataAccess>;

before(async () => {
  mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok') } }",
    d1Databases: ["DB"],
  });
  const db = await mf.getD1Database("DB");
  await applyMigrations(db);
  const imported = Date.parse("2026-12-07T15:00:00Z");
  const fall = Date.parse("2026-10-17T05:00:00Z");
  await db.batch([
    db.prepare(
      `INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, meeting_ends_at, created_at, updated_at) VALUES ('e-fall', 'fall-2026', 'Fall 2026', 'fall', 2026, 'archived', ${fall - 2 * 86400000}, ${fall}, 1, 1)`,
    ),
    ...[
      ["d-linked", "program", "fall-2026-program", 2026, "fall", "e-fall"],
      ["d-sameyear", "abstract_book", "fall-2026-abstract-book", 2026, "fall", null],
      ["d-nomeeting", "abstract_book", "spring-1999-abstract-book", 1999, "spring", null],
    ].map(([id, category, slug, year, season, editionId]) =>
      db.prepare(
        `INSERT INTO document (id, category, status, source, title, year, season, edition_id, slug, mime_type, file_kind, created_at, updated_at) VALUES ('${id}', '${category}', 'published', 'uploaded', '${slug}', ${year}, '${season}', ${editionId ? `'${editionId}'` : "NULL"}, '${slug}', 'application/pdf', 'pdf', ${imported}, ${imported})`,
      ),
    ),
  ]);
  da = getDataAccess({ DB: db } as unknown as Env);
});
after(() => mf.dispose());

test("a document is dated by its meeting's end, else the day it was added", async () => {
  const rows = await da.documents.listRecent(["program", "abstract_book"], 10);
  const dated = Object.fromEntries(rows.map((r) => [r.slug, r.publishedAt.toISOString()]));
  assert.equal(dated["fall-2026-program"], "2026-10-17T05:00:00.000Z");
  assert.equal(dated["fall-2026-abstract-book"], "2026-10-17T05:00:00.000Z");
  assert.equal(dated["spring-1999-abstract-book"], "2026-12-07T15:00:00.000Z");
});
