import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { Miniflare } from "miniflare";
import {
  constraintRules,
  LATER_STEPS,
  laterMigrationSql,
  widenedAbstractLevelsSql,
  migrationSql,
  rulesAt0061,
  violationQueries,
} from "../app/lib/data-access/constraints";
import { openTestData } from "./d1";

// The database's own rules (drizzle/0061_check_triggers.sql, written by scripts/db-constraints.ts): a bad word, a negative
// price or an out-of-scale score aborts the write; a row from before the rules is left alone and still updates.
// A scenario: the cases run in order on one database, each starting from what the cases before it left, so run the
// file whole (a single case run alone with --test-name-pattern or .only starts from an empty meeting).
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;

before(async () => {
  ({ mf } = await openTestData());
  db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u', 'u@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed', 'e', 'E', 'spring', 2027, 'registration_open', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO rubric_criterion (id, edition_id, label, scale_min, scale_max, created_at) VALUES ('c', 'ed', 'Clarity', 1, 5, 1)",
    ),
  ]);
});
after(() => mf.dispose());

const refused = (sql: string, message: RegExp) => assert.rejects(db.prepare(sql).run(), message);

// The generated triggers in a piece of SQL: a migration may hold other statements, and hand-written triggers, beside them.
const checkTriggers = (sql: string) =>
  sql
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter((statement) => /CREATE TRIGGER `ck_\w+_(ins|upd)`/.test(statement));

test("every migration's check triggers are exactly what the generator prints", () => {
  const generated = new Map([
    ["0061_check_triggers.sql", migrationSql()],
    ["0098_abstract_post_baccalaureate.sql", widenedAbstractLevelsSql()],
    ...LATER_STEPS.map((step) => [step.file, laterMigrationSql(step)] as const),
  ]);
  const files = readdirSync("drizzle").filter((file) => file.endsWith(".sql"));
  for (const file of files) {
    assert.deepEqual(
      checkTriggers(readFileSync(`drizzle/${file}`, "utf8")),
      checkTriggers(generated.get(file) ?? ""),
      file,
    );
  }
  for (const file of generated.keys()) assert.ok(files.includes(file), `${file} exists`);
  assert.ok(constraintRules().length > rulesAt0061().length, "0067 holds the rules 0061 lacks");
  assert.ok(constraintRules().length > 40, "the schema's word lists are all covered");
});

test("a word outside its list is refused on insert and on update", async () => {
  await refused(
    "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('bad', 'b', 'B', 'spring', 2027, 'nonsense', 1, 1)",
    /edition: status is one of/,
  );
  await refused(
    "UPDATE edition SET status = 'nonsense' WHERE id = 'ed'",
    /edition: status is one of/,
  );
  await db.prepare("UPDATE edition SET status = 'registration_open' WHERE id = 'ed'").run();
});

test("a column left to its default is checked with the default", async () => {
  await db
    .prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, created_at, updated_at) VALUES ('a1', 'ed', 'u', 'T', 1, 1)",
    )
    .run();
  assert.equal(
    (await db.prepare("SELECT status FROM abstract WHERE id = 'a1'").first<{ status: string }>())
      ?.status,
    "draft",
  );
});

test("post_baccalaureate is a level the abstract table accepts, and a made-up one is still refused", async () => {
  await db.prepare("UPDATE abstract SET level = 'post_baccalaureate' WHERE id = 'a1'").run();
  await refused(
    "UPDATE abstract SET level = 'kindergarten' WHERE id = 'a1'",
    /abstract: level is one of/,
  );
});

test("a negative or fractional price, an early price above the price and a lone early date are refused", async () => {
  const fee = (extra: string) =>
    `INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, early_amount_cents, early_until, created_at) VALUES ${extra}`;
  await refused(fee("('f1', 'ed', 'attendance', 'X', -1, NULL, NULL, 1)"), /amount_cents/);
  await refused(fee("('f2', 'ed', 'attendance', 'X', 10.5, NULL, NULL, 1)"), /amount_cents/);
  await refused(fee("('f3', 'ed', 'attendance', 'X', 2000000, NULL, NULL, 1)"), /\$10,000/);
  await refused(fee("('f4', 'ed', 'attendance', 'X', 5000, 6000, 1, 1)"), /early price/);
  await refused(fee("('f5', 'ed', 'attendance', 'X', 5000, NULL, 1, 1)"), /early price/);
  await db.prepare(fee("('f6', 'ed', 'attendance', 'X', 5000, 4000, 1, 1)")).run();
  await refused(
    "UPDATE registration_category SET amount_cents = -5 WHERE id = 'f6'",
    /amount_cents/,
  );
  await refused(
    "UPDATE registration_category SET amount_cents = 3000 WHERE id = 'f6'",
    /early price/,
  );
});

test("a score outside its criterion's scale is refused, and one inside it is kept", async () => {
  await db.batch([
    db.prepare(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('ra', 'ed', 'a1', 'u', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO review (id, assignment_id, edition_id, abstract_id, reviewer_id, created_at, updated_at) VALUES ('r', 'ra', 'ed', 'a1', 'u', 1, 1)",
    ),
  ]);
  await refused(
    "INSERT INTO review_score (id, review_id, criterion_id, score) VALUES ('s1', 'r', 'c', 9)",
    /inside its criterion's scale/,
  );
  await db
    .prepare(
      "INSERT INTO review_score (id, review_id, criterion_id, score) VALUES ('s2', 'r', 'c', 4)",
    )
    .run();
  await refused(
    "UPDATE review_score SET score = 0 WHERE id = 's2'",
    /inside its criterion's scale/,
  );
  await refused(
    "INSERT INTO judge_score (assignment_id, criterion_id, score) VALUES ('x', 'y', 6)",
    /score is a whole number from 1 to 5/,
  );
});

test("a row from before the rules is left alone and still updates, until its bad column is touched", async () => {
  // The row is written as if the trigger were not there yet, then the trigger comes back.
  const insertTrigger = migrationSql()
    .split("--> statement-breakpoint")
    .find((statement) => statement.includes("`ck_edition_ins`"))!;
  await db.prepare("DROP TRIGGER `ck_edition_ins`").run();
  await db
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('old', 'o', 'Old', 'spring', 2026, 'legacy_word', 1, 1)",
    )
    .run();
  await db.prepare(insertTrigger).run();
  // The pre-deploy query names it.
  const violations = async () =>
    (
      await Promise.all(
        violationQueries().map((q) => db.prepare(q).all<{ rule: string; rows: number }>()),
      )
    ).flatMap((r: { results: unknown[] }) => r.results as { rule: string; rows: number }[]);
  const found = await violations();
  assert.deepEqual(
    found.map((f: { rule: string; rows: number }) => [f.rule.split(" is one of")[0], f.rows]),
    [["edition: status", 1]],
  );
  // Other columns of that row still update; its bad column takes only a good word.
  await db.prepare("UPDATE edition SET name = 'Old, renamed' WHERE id = 'old'").run();
  await refused("UPDATE edition SET status = 'another_word' WHERE id = 'old'", /edition: status/);
  await db.prepare("UPDATE edition SET status = 'complete' WHERE id = 'old'").run();
  assert.deepEqual(await violations(), []);
});

test("a ledger entry's amount is whole cents and its words are on their lists, and a balance may be negative", async () => {
  await db
    .prepare(
      "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES ('rc', 'ed', 'attendance', 'Student', 100, 1)",
    )
    .run();
  const insert = (id: string, balance: string) =>
    `INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, total_cents, balance_cents, created_at, updated_at) VALUES ('${id}', 'ed', 'u', 'rc', 'Student', 'A', 'B', '${id}@example.com', 100, ${balance}, 1, 1)`;
  // Owed back is a negative balance, so a whole negative number is fine; a fraction is not.
  await db.prepare(insert("r1", "-250")).run();
  await db.prepare(insert("r2", "NULL")).run();
  await refused(insert("r3", "1.5"), /registration: balance_cents is a whole number of cents/);
  const entry = (id: string, kind: string, amount: string, role = "NULL") =>
    `INSERT INTO registration_entry (id, registration_id, edition_id, kind, amount_cents, currency, actor_role, created_at) VALUES ('${id}', 'r1', 'ed', '${kind}', ${amount}, 'usd', ${role}, 1)`;
  await db.prepare(entry("e1", "payment", "-100")).run();
  await refused(entry("e2", "nonsense", "1"), /registration_entry: kind is one of /);
  await refused(entry("e3", "charge", "1.5"), /registration_entry: amount_cents is a whole number/);
  await refused(
    entry("e4", "charge", "1", "'stranger'"),
    /registration_entry: actor_role is one of registrant, organizer/,
  );
});

test("a second topic, session speaker, capture, or officers' forward is refused (0103)", async () => {
  const add = (table: string, columns: string, values: string) =>
    db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${values})`).run();
  const topic = "id, edition_id, name, sort_order, created_at";
  await add("abstract_category", topic, "'t1', 'ed', 'Virology', 0, 1");
  await assert.rejects(add("abstract_category", topic, "'t2', 'ed', 'VIROLOGY', 0, 1"), /UNIQUE/);

  const speaker = "id, edition_id, name, sort_order, created_at, updated_at";
  await add("invited_speaker", speaker, "'sp', 'ed', 'Dr. Speaker', 0, 1, 1");
  const session = "id, edition_id, title, sort_order, created_at, updated_at";
  await add("program_session", session, "'s1', 'ed', 'Morning', 0, 1, 1");
  await add("program_session", session, "'s2', 'ed', 'Evening', 1, 1, 1");
  const item = "id, session_id, speaker_id, kind, sort_order, created_at, updated_at";
  await add("program_item", item, "'i1', 's1', 'sp', 'keynote', 0, 1, 1");
  await assert.rejects(add("program_item", item, "'i2', 's1', 'sp', 'panel', 1, 1, 1"), /UNIQUE/);
  // The same speaker in another session, and any number of items with none, are fine.
  await add("program_item", item, "'i3', 's2', 'sp', 'panel', 0, 1, 1");
  await add("program_item", item, "'i4', 's1', NULL, 'break', 2, 1, 1");
  await add("program_item", item, "'i5', 's1', NULL, 'break', 3, 1, 1");

  const paid =
    "id, edition_id, payer_id, provider, provider_order_id, provider_capture_id, amount_cents, created_at, updated_at";
  await add("payment", paid, "'p1', 'ed', 'u', 'paypal', 'O1', 'CAP', 100, 1, 1");
  await assert.rejects(
    add("payment", paid, "'p2', 'ed', 'u', 'paypal', 'O2', 'CAP', 100, 1, 1"),
    /UNIQUE/,
  );
  await add("payment", paid, "'p3', 'ed', 'u', 'paypal', 'O3', NULL, 100, 1, 1");
  await add("payment", paid, "'p4', 'ed', 'u', 'paypal', 'O4', NULL, 100, 1, 1");

  const forward = "id, address, destination, created_at";
  await add("mail_forward", forward, "'f1', 'chairs', NULL, 1");
  await assert.rejects(add("mail_forward", forward, "'f2', 'chairs', NULL, 1"), /UNIQUE/);
  await add("mail_forward", forward, "'f3', 'chairs', 'a@inbox.test', 1");
});
