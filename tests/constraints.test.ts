import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Miniflare } from "miniflare";
import {
  constraintRules,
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

test("the migration files are exactly what the generator prints", () => {
  assert.equal(readFileSync("drizzle/0061_check_triggers.sql", "utf8"), migrationSql());
  assert.equal(readFileSync("drizzle/0067_people_check_triggers.sql", "utf8"), laterMigrationSql());
  assert.equal(readFileSync("drizzle/0073_flows_check_triggers.sql", "utf8"), laterMigrationSql(1));
  assert.equal(readFileSync("drizzle/0080_entry_check_triggers.sql", "utf8"), laterMigrationSql(2));
  assert.equal(
    readFileSync("drizzle/0082_refund_check_triggers.sql", "utf8"),
    laterMigrationSql(3),
  );
  assert.equal(
    readFileSync("drizzle/0087_dispute_check_triggers.sql", "utf8"),
    laterMigrationSql(5),
  );
  // 0090 also holds drizzle's ALTERs and a hand-written trigger, so it must contain the generator's triggers whole.
  assert.ok(
    readFileSync("drizzle/0090_test_meeting.sql", "utf8").includes(laterMigrationSql(6).trim()),
    "0090 holds the generated triggers",
  );
  assert.ok(
    readFileSync("drizzle/0092_member_list.sql", "utf8").includes(laterMigrationSql(7).trim()),
    "0092 holds the generated triggers",
  );
  assert.ok(
    readFileSync("drizzle/0094_member_list_spelling_added.sql", "utf8").includes(
      laterMigrationSql(8).trim(),
    ),
    "0094 holds the generated triggers",
  );
  assert.equal(
    readFileSync("drizzle/0098_abstract_post_baccalaureate.sql", "utf8")
      .split("\n")
      .slice(1)
      .join("\n"),
    widenedAbstractLevelsSql(),
  );
  assert.ok(
    readFileSync("drizzle/0099_judging_rubrics.sql", "utf8").includes(laterMigrationSql(11).trim()),
    "0099 holds the generated triggers",
  );
  assert.ok(
    readFileSync("drizzle/0100_meeting_plan.sql", "utf8").includes(laterMigrationSql(12).trim()),
    "0100 holds the generated triggers",
  );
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
