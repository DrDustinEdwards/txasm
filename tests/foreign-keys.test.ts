import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { is } from "drizzle-orm";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { Miniflare } from "miniflare";
import * as schema from "../app/db/schema";
import { openTestData } from "./d1";

// The foreign keys the live database has, against the ones schema.ts declares. They were once added to the schema without
// a migration that rebuilt the table, so the live ones differ in what happens on delete. ALLOWED lists each one still missing; the test
// fails when a new difference appears, and when a listed one is fixed (so the list shrinks). They are accepted, not work to do: a rebuild
// that closes them is unsafe on D1 (docs/cutover.md), and the access layer does what the key would.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
before(async () => {
  ({ mf } = await openTestData());
  db = await mf.getD1Database("DB");
});
after(() => mf.dispose());

const ALLOWED = new Set<string>([
  "missing in the database: author.person_id -> person.id on delete set null",
  "not in the schema: author.person_id -> person.id on delete no action",
  "missing in the database: award_recipient.person_id -> person.id on delete set null",
  "missing in the database: award_recipient.abstract_id -> abstract.id on delete set null",
  "missing in the database: award_recipient.mentor_person_id -> person.id on delete set null",
  "not in the schema: award_recipient.abstract_id -> abstract.id on delete no action",
  "not in the schema: award_recipient.mentor_person_id -> person.id on delete no action",
  "not in the schema: award_recipient.person_id -> person.id on delete no action",
  "missing in the database: branch_officer.person_id -> person.id on delete set null",
  "not in the schema: branch_officer.person_id -> person.id on delete no action",
  "missing in the database: program_item.speaker_id -> invited_speaker.id on delete set null",
  "not in the schema: program_item.speaker_id -> invited_speaker.id on delete no action",
]);

test("the database's foreign keys are the schema's, except the ones listed", async () => {
  const tables = [
    ...new Set(Object.values(schema).filter((v) => is(v, SQLiteTable))),
  ] as SQLiteTable[];
  const differences: string[] = [];
  for (const table of tables) {
    const config = getTableConfig(table);
    const declared = config.foreignKeys.map((fk) => {
      const ref = fk.reference();
      return `${config.name}.${ref.columns.map((c) => c.name)} -> ${getTableConfig(ref.foreignTable).name}.${ref.foreignColumns.map((c) => c.name)} on delete ${fk.onDelete ?? "no action"}`;
    });
    const live = (
      (await db.prepare(`PRAGMA foreign_key_list(${config.name})`).all()).results as {
        from: string;
        table: string;
        to: string;
        on_delete: string;
      }[]
    ).map(
      (r) =>
        `${config.name}.${r.from} -> ${r.table}.${r.to} on delete ${r.on_delete.toLowerCase()}`,
    );
    for (const key of declared)
      if (!live.includes(key)) differences.push(`missing in the database: ${key}`);
    for (const key of live)
      if (!declared.includes(key)) differences.push(`not in the schema: ${key}`);
  }
  const unlisted = differences.filter((d) => !ALLOWED.has(d));
  const fixed = [...ALLOWED].filter((d) => !differences.includes(d));
  assert.deepEqual(unlisted, [], "a foreign key differs and is not listed");
  assert.deepEqual(fixed, [], "a listed difference is gone: remove it from ALLOWED");
});
