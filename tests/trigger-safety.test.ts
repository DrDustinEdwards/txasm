import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Miniflare } from "miniflare";
import { latestDump, restoreDump, type D1Like, type R2Like } from "@dustinedwards/d1-dump";
import { getMeetingImporter, type Actor } from "../app/lib/data-access";
import { runNightlyBackup } from "../app/lib/backup.server";
import { applyMigrations } from "./d1";

// What the database's check triggers (migration 0061) must let through: a restore of a backup that holds a row from before the
// rules, and every row shape the seed and import scripts write. A rule that refused one would stop a restore or an import
// that cannot be repaired by hand, so each shape is run through the real triggers here.
let mf: Miniflare;
let db: D1Like;
let scratch: D1Like;
let bucket: R2Like;

before(async () => {
  mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok') } }",
    d1Databases: ["DB", "SCRATCH"],
    r2Buckets: ["BOOKS"],
  });
  db = (await mf.getD1Database("DB")) as unknown as D1Like;
  scratch = (await mf.getD1Database("SCRATCH")) as unknown as D1Like;
  bucket = (await mf.getR2Bucket("BOOKS")) as unknown as R2Like;
  await applyMigrations(db);
});
after(() => mf.dispose());

const migrations = () => {
  const dir = new URL("../drizzle/", import.meta.url);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .flatMap((f) => readFileSync(new URL(f, dir), "utf8").split("--> statement-breakpoint"))
    .filter((s) => s.trim());
};

test("a backup that holds a row from before the rules restores whole, and the rules are back on the restored database", async () => {
  const trigger = migrations().find((s) => s.includes("`ck_edition_ins`"))!;
  await db
    .prepare(
      "INSERT INTO platform_settings (id, org_name, created_at, updated_at) VALUES ('default', 'TXASM', 1, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('u1', 'Ada', 'ada@example.org', 1, 1, 1)",
    )
    .run();
  // A row that breaks a rule, as one written before the triggers existed would.
  await db.prepare("DROP TRIGGER `ck_edition_ins`").run();
  await db
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('old', 'old', 'Old', 'fall', 2001, 'retired', 1, 1)",
    )
    .run();
  await db.prepare(trigger).run();
  await assert.rejects(
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('new', 'new', 'New', 'fall', 2002, 'retired', 1, 1)",
      )
      .run(),
    /edition: status is one of/,
  );

  await runNightlyBackup({ DB: db, BOOKS: bucket } as unknown as Parameters<
    typeof runNightlyBackup
  >[0]);
  const latest = await latestDump(bucket);
  await restoreDump(scratch, bucket, latest!.prefix);

  const kept = await scratch.prepare("SELECT status FROM edition WHERE id = 'old'").all();
  assert.deepEqual(kept.results, [{ status: "retired" }], "the legacy row came back as it was");
  const rules = await scratch
    .prepare(
      "SELECT count(*) AS n FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'ck\\_%' ESCAPE '\\'",
    )
    .all();
  assert.ok(
    Number((rules.results[0] as { n: number }).n) >= 60,
    "the check triggers are on the restored database",
  );
  await assert.rejects(
    scratch
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('x', 'x', 'X', 'fall', 2003, 'nonsense', 1, 1)",
      )
      .run(),
    /edition: status is one of/,
  );
});

const admin: Actor = { userId: "system-import", grants: [{ role: "admin", editionId: null }] };

test("every meeting file in scripts/seed-data imports through the triggers, one abstract of each level and format", async () => {
  const importer = getMeetingImporter({ DB: db } as unknown as Env);
  await importer.ensureSystemUser();
  const seen = new Set<string>();
  const files = readdirSync("scripts/seed-data").filter((f) =>
    /^(spring|fall)-\d{4}\.json$/.test(f),
  );
  assert.ok(files.length >= 20);
  for (const file of files) {
    const data = JSON.parse(readFileSync(join("scripts/seed-data", file), "utf8"));
    const m = data.meeting;
    const edition = await importer.createArchivedEdition(admin, {
      slug: m.slug,
      name: m.name,
      season: m.season,
      year: m.year,
      status: m.status,
      meetingStartsAt: m.meetingStartsAt ? new Date(m.meetingStartsAt) : null,
      meetingEndsAt: m.meetingEndsAt ? new Date(m.meetingEndsAt) : null,
      venueName: m.venueName ?? null,
      city: m.city ?? null,
    });
    for (const a of data.abstracts) {
      const shape = `${a.level}/${a.format}/${a.code ? "printed" : "none"}`;
      if (seen.has(shape)) continue;
      seen.add(shape);
      await importer.createAcceptedAbstract(admin, {
        editionId: edition.id,
        submitterId: "system-import",
        title: a.title_html,
        body: a.body_html ?? "",
        level: a.level ?? null,
        format: a.format,
        categoryId: null,
        code: a.code ?? null,
      });
    }
  }
  assert.ok(seen.size >= 5, [...seen].join(", "));
});

test("the document load plan writes rows the triggers accept", () => {
  const dir = mkdtempSync(join(tmpdir(), "docs-"));
  const out = join(dir, "out");
  const pdfs = join(dir, "pdfs");
  mkdirSync(pdfs);
  const { documents } = JSON.parse(
    readFileSync("scripts/seed-data/documents-live.json", "utf8"),
  ) as {
    documents: Array<{ file: string }>;
  };
  for (const d of documents) writeFileSync(join(pdfs, d.file), "%PDF-");
  const run = spawnSync(process.execPath, ["scripts/documents-load-plan.ts", pdfs, out], {
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr);
  const sqlite = migrated();
  sqlite.exec(readFileSync(join(out, "load.sql"), "utf8"));
  const count = sqlite.prepare("SELECT count(*) AS n FROM document").get() as { n: number };
  assert.equal(count.n, documents.length);
});

function migrated(): DatabaseSync {
  const sqlite = new DatabaseSync(":memory:");
  for (const statement of migrations()) sqlite.exec(statement);
  return sqlite;
}

test("the seed and one-off SQL scripts run through the triggers on a database with the rows they touch", () => {
  const sqlite = migrated();
  sqlite.exec(`
    INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at, meeting_starts_at)
      VALUES ('e', 'fall-2026', 'Fall 2026', 'fall', 2026, 'archived', 1, 1, 1790000000000);
    INSERT INTO registration_category (id, edition_id, label, amount_cents, early_amount_cents, early_until, created_at)
      VALUES ('c', 'e', 'Member', 10000, 8000, 1780000000000, 1);
    INSERT INTO user (id, email, created_at, updated_at) VALUES ('u', 'u@example.org', 1, 1);
    INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at)
      VALUES ('a', 'e', 'u', 'T', 'accepted', 1, 1);
    INSERT INTO decision (id, edition_id, abstract_id, outcome, presentation_type, decided_by_id, decided_at, created_at, updated_at)
      VALUES ('d', 'e', 'a', 'accept', 'poster', 'u', 1, 1, 1);
    INSERT INTO decision_release (abstract_id, edition_id, released_by_id, released_at) VALUES ('a', 'e', 'u', 1);
  `);
  for (const file of [
    "seed-institutions.sql",
    "seed-platform-settings.sql",
    "backfill-abstract-format-2026-12-08.sql",
    "fix-times-to-central-2026-12-08.sql",
    "fix-times-to-central-2026-12-08-undo.sql",
    "fix-award-recipients-2026-12-08.sql",
    "fix-award-recipients-2026-12-08-undo.sql",
  ]) {
    assert.doesNotThrow(() => sqlite.exec(readFileSync(join("scripts", file), "utf8")), file);
  }
});
