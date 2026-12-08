import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Miniflare } from "miniflare";
import { fromDateTimeLocal } from "capsomer/behavior/field";
import { MEETING_ZONE } from "../app/lib/format";
import { openTestData } from "./d1";

// scripts/fix-times-to-central-2026-12-08.sql moves times that were typed as Central and stored as UTC.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;

const WALL = [
  "2025-11-07T00:00",
  "2026-01-15T11:59",
  "2026-03-07T23:59",
  "2026-03-08T03:30",
  "2026-07-04T08:30",
  "2026-10-31T23:59",
  "2026-11-01T01:30",
  "2026-11-03T23:59",
  "2027-03-14T12:00",
];
const asUtc = (wall: string) => Date.parse(`${wall}:00Z`);

async function run(file: string) {
  const sql = readFileSync(new URL(`../scripts/${file}`, import.meta.url), "utf8")
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n");
  for (const statement of sql.split(/;\s*\n/).filter((s) => s.trim())) {
    await db.prepare(statement).run();
  }
}

before(async () => {
  ({ mf } = await openTestData());
  db = await mf.getD1Database("DB");
  await db.batch([
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, submission_deadline, meeting_starts_at, created_at, updated_at) VALUES ('ed', 's', 'S', 'spring', 2027, 'draft', ?, ?, 1, 1)",
      )
      .bind(asUtc(WALL[7]), asUtc(WALL[0])),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed2', 's2', 'S2', 'fall', 2027, 'draft', 1, 1)",
    ),
    ...WALL.map((w, i) =>
      db
        .prepare(
          "INSERT INTO program_session (id, edition_id, title, starts_at, sort_order, created_at, updated_at) VALUES (?, 'ed2', 't', ?, 0, 1, 1)",
        )
        .bind(`ps${i}`, asUtc(w)),
    ),
  ]);
});

after(() => mf.dispose());

const sessions = async () =>
  (
    await db
      .prepare("SELECT id, starts_at FROM program_session ORDER BY id")
      .all<{ id: string; starts_at: number }>()
  ).results;

test("the fix moves every typed time to its Central instant, once, and the undo puts the old values back", async () => {
  await run("fix-times-to-central-2026-12-08.sql");
  const moved = await sessions();
  WALL.forEach((w, i) => {
    assert.equal(moved[i].starts_at, fromDateTimeLocal(w, MEETING_ZONE)!.getTime(), w);
  });
  const ed = await db
    .prepare(
      "SELECT submission_deadline s, meeting_starts_at m, review_deadline r FROM edition WHERE id = 'ed'",
    )
    .first<{ s: number; m: number; r: number | null }>();
  assert.equal(ed?.s, fromDateTimeLocal(WALL[7], MEETING_ZONE)!.getTime());
  assert.equal(ed?.m, fromDateTimeLocal(WALL[0], MEETING_ZONE)!.getTime());
  assert.equal(ed?.r, null);

  await run("fix-times-to-central-2026-12-08.sql"); // a second run changes nothing
  assert.deepEqual(await sessions(), moved);

  await run("fix-times-to-central-2026-12-08-undo.sql");
  const back = await sessions();
  WALL.forEach((w, i) => assert.equal(back[i].starts_at, asUtc(w), w));
  const tables = await db
    .prepare("SELECT name FROM sqlite_master WHERE name LIKE 'time_fix%'")
    .all();
  assert.equal(tables.results.length, 0);
});

// 2026-12-08T10:04:00Z, the merge of the Central-time code: a row saved after it is already Central.
const DEPLOY_MS = 1796724240000;

test("a row saved after the Central-time deploy is skipped and listed, not moved a second time", async () => {
  const typed = asUtc(WALL[7]); // stored as typed: the old reading
  const central = fromDateTimeLocal(WALL[7], MEETING_ZONE)!.getTime();
  await db.batch([
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, submission_deadline, created_at, updated_at) VALUES ('ed-old', 'o', 'Old save', 'spring', 2030, 'draft', ?, 1, ?)",
      )
      .bind(typed, DEPLOY_MS - 1),
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, submission_deadline, created_at, updated_at) VALUES ('ed-new', 'n', 'New save', 'fall', 2030, 'draft', ?, 1, ?)",
      )
      .bind(central, DEPLOY_MS + 1),
    db
      .prepare(
        "INSERT INTO program_session (id, edition_id, title, starts_at, sort_order, created_at, updated_at) VALUES ('ps-new', 'ed-new', 'Saved after', ?, 0, 1, ?)",
      )
      .bind(central, DEPLOY_MS + 5),
    db
      .prepare(
        "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, early_amount_cents, early_until, created_at) VALUES ('rc-new', 'ed-new', 'attendance', 'Early', 100, 50, ?, ?)",
      )
      .bind(central, DEPLOY_MS + 9),
  ]);
  await run("fix-times-to-central-2026-12-08.sql");
  const deadlines = await db
    .prepare(
      "SELECT id, submission_deadline AS d FROM edition WHERE id IN ('ed-old', 'ed-new') ORDER BY id",
    )
    .all<{ id: string; d: number }>();
  assert.deepEqual(deadlines.results, [
    { id: "ed-new", d: central }, // left as saved
    { id: "ed-old", d: central }, // moved from the old reading
  ]);
  assert.equal(
    (
      await db
        .prepare("SELECT early_until e FROM registration_category WHERE id = 'rc-new'")
        .first<{ e: number }>()
    )?.e,
    central,
  );
  const skipped = await db
    .prepare("SELECT tbl, row_id, label FROM time_fix_2026_12_08_skipped ORDER BY tbl, row_id")
    .all();
  assert.deepEqual(skipped.results, [
    { tbl: "edition", row_id: "ed-new", label: "New save" },
    { tbl: "program_session", row_id: "ps-new", label: "Saved after" },
    { tbl: "registration_category", row_id: "rc-new", label: "Early" },
  ]);
  // Running again lists the same rows and moves nothing.
  await run("fix-times-to-central-2026-12-08.sql");
  assert.equal(
    (await db.prepare("SELECT count(*) n FROM time_fix_2026_12_08_skipped").first<{ n: number }>())
      ?.n,
    3,
  );
  await run("fix-times-to-central-2026-12-08-undo.sql");
  assert.equal(
    (
      await db
        .prepare("SELECT submission_deadline d FROM edition WHERE id = 'ed-new'")
        .first<{ d: number }>()
    )?.d,
    central,
  );
});
