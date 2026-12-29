import { test } from "node:test";
import assert from "node:assert/strict";
import { getTableName } from "drizzle-orm";
import { ACCOUNT_REFERENCES } from "../app/lib/data-access/account";
import { REFUND_WAIVER_NOTE } from "../app/lib/registration-money";
import { d1, dataAccess, setUpTwoMeetings } from "./two-meetings";

// Deleting an account (what it keeps, what it clears, what refuses it) and the daily prune of personal details and
// old messages, against the same two meetings as authorization.test.ts.
setUpTwoMeetings();

test("deleting an account keeps its meeting records and refuses only an active role", async () => {
  const tables = await d1
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all<{ name: string }>();
  const blocking = new Set<string>();
  for (const { name } of tables.results.filter((t) => !/^(_cf_|sqlite_|d1_)/.test(t.name))) {
    const keys = await d1
      .prepare(`PRAGMA foreign_key_list("${name}")`)
      .all<{ table: string; from: string; on_delete: string }>();
    for (const key of keys.results)
      if (key.table === "user" && key.on_delete !== "CASCADE") blocking.add(`${name}.${key.from}`);
  }
  assert.deepEqual(
    new Set(ACCOUNT_REFERENCES.map(([table, column]) => `${getTableName(table)}.${column.name}`)),
    blocking,
  );

  assert.deepEqual(await dataAccess.account.deletionBlockers("u-author"), []);
  await d1
    .prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-leaving', 'leaving@example.com', 1, 1)",
    )
    .run();
  await d1
    .prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g-leaving', 'u-leaving', 'reviewer', 'ed-a', 'active', 1)",
    )
    .run();
  assert.deepEqual(await dataAccess.account.deletionBlockers("u-leaving"), ["role"]);
  await d1.prepare("UPDATE role_grant SET status = 'revoked' WHERE id = 'g-leaving'").run();
  assert.deepEqual(await dataAccess.account.deletionBlockers("u-leaving"), []);
  await d1.prepare("DELETE FROM user WHERE id = 'u-leaving'").run();

  // The author owns an abstract: handing over keeps the abstract and its author line, drops the contact email, and lets the user row go.
  const abstractsBefore = await d1
    .prepare("SELECT COUNT(*) AS n FROM abstract WHERE submitter_id = 'u-author'")
    .first<{ n: number }>();
  assert.ok(abstractsBefore && abstractsBefore.n > 0);
  await d1
    .prepare(
      "INSERT INTO author (id, abstract_id, user_id, first_name, last_name, email, ordinal, created_at) SELECT 'au-test', id, 'u-author', 'Ada', 'Lovelace', 'ada@example.com', 1, 1 FROM abstract WHERE submitter_id = 'u-author' LIMIT 1",
    )
    .run();
  // A co-author line the submitter filled in with the same address, in other case.
  await d1
    .prepare(
      "INSERT INTO author (id, abstract_id, user_id, first_name, last_name, email, ordinal, created_at) SELECT 'au-co', a.id, NULL, 'Co', 'Author', upper(u.email), 9, 1 FROM abstract a, user u WHERE a.submitter_id = 'u-author' AND u.id = 'u-author' LIMIT 1",
    )
    .run();
  // An id kept as plain text (who handled a payment matter) is handed over like the rest.
  await d1
    .prepare(
      "INSERT INTO unmatched_payment_event (id, provider, provider_event_id, event_type, resource_id, summary, received_at, handled_by_id) VALUES ('ue-1', 'paypal', 'WH-ue-1', 'X', 'R-1', 'x', 1, 'u-author')",
    )
    .run();
  await dataAccess.account.handOverRecords("u-author");
  const handler = await d1
    .prepare("SELECT handled_by_id FROM unmatched_payment_event WHERE id = 'ue-1'")
    .first();
  assert.deepEqual(handler, { handled_by_id: "deleted-u-author" });
  const coLine = await d1
    .prepare("SELECT email FROM author WHERE id = 'au-co'")
    .first<{ email: string | null }>();
  assert.equal(coLine?.email, null);
  await dataAccess.account.handOverRecords("u-author"); // a retry after a half-finished delete changes nothing
  await d1.prepare("DELETE FROM user WHERE id = 'u-author'").run();
  const kept = await d1
    .prepare("SELECT COUNT(*) AS n FROM abstract WHERE submitter_id = 'deleted-u-author'")
    .first<{ n: number }>();
  assert.equal(kept?.n, abstractsBefore.n);
  const line = await d1
    .prepare("SELECT first_name, last_name, email, user_id FROM author WHERE id = 'au-test'")
    .first<Record<string, unknown>>();
  assert.deepEqual(line, {
    first_name: "Ada",
    last_name: "Lovelace",
    email: null,
    user_id: "deleted-u-author",
  });
  const heir = await d1
    .prepare("SELECT name, email FROM user WHERE id = 'deleted-u-author'")
    .first<Record<string, unknown>>();
  assert.deepEqual(heir, { name: "Deleted account", email: "deleted-u-author@deleted.invalid" });
});

test("deleting an account clears its own health-adjacent details and the address, but keeps the attendance record and other people's registrations", async () => {
  const run = (sql: string) => d1.prepare(sql).run();
  await run(
    "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-gone', 'gone@example.com', 1, 1), ('u-named', 'named@example.com', 1, 1)",
  );
  await run(
    "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES ('rc-1', 'ed-a', 'attendance', 'Student', 0, 1)",
  );
  for (const [id, by, email] of [
    ["r-gone", "u-gone", "someone-else@example.com"],
    ["r-own", "u-stranger", "gone@example.com"],
    ["r-keep", "u-stranger", "keep@example.com"],
  ]) {
    await run(
      `INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, dietary, access_needs, emergency_contact, total_cents, created_at, updated_at) VALUES ('${id}', 'ed-a', '${by}', 'rc-1', 'Student', 'Zed', 'Q', '${email}', 'vegan', 'ramp', 'Mom 555-0100', 0, 1, 1)`,
    );
  }
  await run(
    "INSERT INTO abstract (id, edition_id, submitter_id, title, status, mentor_name, mentor_email, created_at, updated_at) VALUES ('m-1', 'ed-a', 'u-stranger', 'Mentored', 'draft', 'Dr Gone', 'Gone@Example.com', 1, 1), ('m-2', 'ed-a', 'u-stranger', 'Other mentor', 'draft', 'Dr Else', 'else@example.com', 1, 1)",
  );
  await run(
    "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-gone', 'Gone Person', 1, 1), ('p-named', 'Named Person', 1, 1)",
  );
  await run(
    "INSERT INTO person_email (id, person_id, email, created_at) VALUES ('pe-gone', 'p-gone', 'gone@example.com', 1), ('pe-named', 'p-named', 'named@example.com', 1)",
  );
  await run(
    "INSERT INTO branch_officer (id, section, role, name, person_id, sort_order, created_at, updated_at) VALUES ('bo-1', 'officer', 'Chair', 'Named Person', 'p-named', 0, 1, 1)",
  );

  await dataAccess.account.handOverRecords("u-gone");
  await dataAccess.account.handOverRecords("u-named");

  const personal = async (id: string) =>
    d1
      .prepare(
        "SELECT dietary, access_needs, emergency_contact, first_name FROM registration WHERE id = ?",
      )
      .bind(id)
      .first<Record<string, unknown>>();
  const cleared = { dietary: null, access_needs: null, emergency_contact: null, first_name: "Zed" };
  // One made for another person is that person's: their answers stay, and it is handed to them to pay, change, or cancel.
  assert.equal((await personal("r-gone"))?.emergency_contact, "Mom 555-0100");
  const handed = await d1
    .prepare("SELECT held_by_attendee, account_deleted_at FROM registration WHERE id = 'r-gone'")
    .first();
  assert.deepEqual(handed, { held_by_attendee: 1, account_deleted_at: null });
  assert.deepEqual(await personal("r-own"), cleared);
  assert.equal((await personal("r-keep"))?.dietary, "vegan");
  // The privacy page says a registration keeps the email it was made with after the account goes.
  const kept = await d1
    .prepare("SELECT email FROM registration WHERE id = 'r-own'")
    .first<{ email: string }>();
  assert.equal(kept?.email, "gone@example.com");

  const mentors = await d1
    .prepare(
      "SELECT id, mentor_name, mentor_email FROM abstract WHERE id IN ('m-1', 'm-2') ORDER BY id",
    )
    .all<Record<string, unknown>>();
  assert.deepEqual(mentors.results, [
    { id: "m-1", mentor_name: null, mentor_email: null },
    { id: "m-2", mentor_name: "Dr Else", mentor_email: "else@example.com" },
  ]);

  const emails = await d1
    .prepare("SELECT email FROM person_email WHERE id IN ('pe-gone', 'pe-named')")
    .all<{ email: string }>();
  // Gone has no public role, so the address is dropped; the officer's stays.
  assert.deepEqual(emails.results, [{ email: "named@example.com" }]);
});

test("the daily prune clears details 90 days after a meeting and deletes old contact messages", async () => {
  const DAY = 86_400_000;
  const now = new Date("2027-06-01T00:00:00Z");
  const at = (daysAgo: number) => now.getTime() - daysAgo * DAY;
  await d1
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, meeting_ends_at, created_at, updated_at) VALUES ('ed-old', 'fall-2025', 'Old meeting', 'fall', 2025, 'archived', ?, 1, 1), ('ed-recent', 'spring-2029', 'Recent meeting', 'spring', 2029, 'complete', ?, 1, 1)",
    )
    .bind(at(100), at(80))
    .run();
  await d1
    .prepare(
      "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES ('rc-old', 'ed-old', 'attendance', 'Student', 0, 1), ('rc-recent', 'ed-recent', 'attendance', 'Student', 0, 1)",
    )
    .run();
  for (const [id, edition, cat] of [
    ["pr-old", "ed-old", "rc-old"],
    ["pr-recent", "ed-recent", "rc-recent"],
  ]) {
    await d1
      .prepare(
        `INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, dietary, access_needs, emergency_contact, total_cents, created_at, updated_at) VALUES ('${id}', '${edition}', 'u-stranger', '${cat}', 'Student', 'Zed', 'Q', '${id}@example.com', 'vegan', 'ramp', 'Mom', 0, 1, 1)`,
      )
      .run();
  }
  await d1
    .prepare(
      "INSERT INTO contact_message (id, name, email, message, created_at) VALUES ('cm-old', 'A', 'a@example.com', 'm', ?), ('cm-new', 'B', 'b@example.com', 'm', ?)",
    )
    .bind(at(400), at(300))
    .run();

  const { getRetention } = await import("../app/lib/data-access");
  const done = await getRetention({ DB: d1 } as unknown as Env).prune(now);
  assert.deepEqual(done, {
    registrations: 1,
    blanked: 0,
    messages: 1,
    mail: 0,
    editions: ["ed-old"],
  });
  const old = await d1
    .prepare(
      "SELECT dietary, access_needs, emergency_contact, first_name, email FROM registration WHERE id = 'pr-old'",
    )
    .first();
  // The name and email stay with the attendance record while the account exists.
  assert.deepEqual(old, {
    dietary: null,
    access_needs: null,
    emergency_contact: null,
    first_name: "Zed",
    email: "pr-old@example.com",
  });
  const recent = await d1
    .prepare("SELECT dietary FROM registration WHERE id = 'pr-recent'")
    .first<{ dietary: string }>();
  assert.equal(recent?.dietary, "vegan");
  const kept = await d1.prepare("SELECT id FROM contact_message").all<{ id: string }>();
  assert.deepEqual(kept.results, [{ id: "cm-new" }]);
});

test("the prune only touches a meeting whose program is out or that is done, and 90 days past its end", async () => {
  const DAY = 86_400_000;
  const now = new Date("2027-06-01T00:00:00Z");
  const ended = now.getTime() - 120 * DAY;
  const statuses = ["draft", "registration_open", "scheduled", "complete", "archived"];
  await d1.batch(
    statuses.map((status, i) =>
      d1
        .prepare(
          `INSERT INTO edition (id, slug, name, season, year, status, meeting_ends_at, created_at, updated_at) VALUES ('pe-${status}', 'prune-${status}', 'Prune ${status}', 'fall', ${2040 + i}, '${status}', ${ended}, 1, 1)`,
        )
        .bind(),
    ),
  );
  await d1.batch([
    ...statuses.map((status) =>
      d1.prepare(
        `INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES ('prc-${status}', 'pe-${status}', 'attendance', 'Student', 0, 1)`,
      ),
    ),
    ...statuses.map((status) =>
      d1.prepare(
        `INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, dietary, total_cents, created_at, updated_at) VALUES ('prr-${status}', 'pe-${status}', 'u-stranger', 'prc-${status}', 'Student', 'Zed', 'Q', 'prr-${status}@example.com', 'vegan', 0, 1, 1)`,
      ),
    ),
  ]);
  const { getRetention } = await import("../app/lib/data-access");
  const done = await getRetention({ DB: d1 } as unknown as Env).prune(now);
  assert.deepEqual([...done.editions].sort(), ["pe-archived", "pe-complete", "pe-scheduled"]);
  const left = await d1
    .prepare(
      "SELECT id FROM registration WHERE id LIKE 'prr-%' AND dietary IS NOT NULL ORDER BY id",
    )
    .all<{ id: string }>();
  assert.deepEqual(
    left.results.map((r) => r.id),
    ["prr-draft", "prr-registration_open"],
  );
});

test("the prune dates a meeting by its start when it has no end, by its creation when it has no dates, and by the day it crosses 90", async () => {
  const DAY = 86_400_000;
  const now = new Date("2028-06-01T00:00:00Z");
  const cases = [
    // id, status, starts (days before now), ends (days before now), whether it is pruned
    ["start-only-91", "scheduled", 91, null, true],
    ["start-only-89", "scheduled", 89, null, false],
    ["ended-91", "scheduled", 120, 91, true],
    ["ended-89", "complete", 120, 89, false],
    ["undated-done", "complete", null, null, true],
    ["undated-draft", "draft", null, null, false],
  ] as const;
  await d1.batch(
    cases.map(([id, status, starts, ends], i) =>
      d1
        .prepare(
          `INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, meeting_ends_at, created_at, updated_at) VALUES ('pd-${id}', 'pd-${id}', 'Prune ${id}', 'fall', ${2060 + i}, '${status}', ${starts === null ? "NULL" : now.getTime() - starts * DAY}, ${ends === null ? "NULL" : now.getTime() - ends * DAY}, 1, 1)`,
        )
        .bind(),
    ),
  );
  await d1.batch([
    ...cases.map(([id]) =>
      d1.prepare(
        `INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES ('pdc-${id}', 'pd-${id}', 'attendance', 'Student', 0, 1)`,
      ),
    ),
    ...cases.map(([id]) =>
      d1.prepare(
        `INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, dietary, total_cents, created_at, updated_at) VALUES ('pdr-${id}', 'pd-${id}', 'u-stranger', 'pdc-${id}', 'Student', 'Zed', 'Q', 'pdr-${id}@example.com', 'vegan', 0, 1, 1)`,
      ),
    ),
  ]);
  const { getRetention } = await import("../app/lib/data-access");
  await getRetention({ DB: d1 } as unknown as Env).prune(now);
  const left = await d1
    .prepare(
      "SELECT id FROM registration WHERE id LIKE 'pdr-%' AND dietary IS NOT NULL ORDER BY id",
    )
    .all<{ id: string }>();
  assert.deepEqual(
    left.results.map((r) => r.id),
    ["pdr-ended-89", "pdr-start-only-89", "pdr-undated-draft"],
  );
});

test("a deleted account's registration keeps its name and email for the set years, then names no one", async () => {
  const held = Date.UTC(2030, 3, 6);
  const yearsOn = (n: number) => new Date(Date.UTC(2030 + n, 3, 7));
  await d1.batch([
    d1.prepare(
      `INSERT INTO edition (id, slug, name, season, year, status, meeting_ends_at, created_at, updated_at) VALUES ('ed-gone', 'spring-2030', 'Gone meeting', 'spring', 2030, 'archived', ${held}, 1, 1)`,
    ),
    d1.prepare(
      "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES ('rc-gone', 'ed-gone', 'attendance', 'Faculty', 13000, 1)",
    ),
    d1.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-departed', 'departed@example.com', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, institution, badge_name, admin_note, check_in_code, total_cents, payment_status, created_at, updated_at) VALUES ('rg-gone', 'ed-gone', 'u-departed', 'rc-gone', 'Faculty', 'Gone', 'Person', 'departed@example.com', 'A School', 'Gone', 'paid by check', 'code-gone', 13000, 'paid', 1, 1), ('rg-stays', 'ed-gone', 'u-stranger', 'rc-gone', 'Faculty', 'Stays', 'Person', 'stays@example.com', 'A School', NULL, NULL, NULL, 13000, 'paid', 1, 1)",
    ),
  ]);
  // A registration they handed to someone else names them only in the hand-over's ledger line.
  await d1
    .prepare(
      "INSERT INTO registration_entry (id, registration_id, edition_id, kind, amount_cents, from_text, to_text, created_at) VALUES ('re-moved', 'rg-stays', 'ed-gone', 'transfer', 0, 'Gone Person (Departed@Example.com)', 'Stays Person (stays@example.com)', 1)",
    )
    .run();
  await dataAccess.account.handOverRecords("u-departed");
  assert.deepEqual(
    await d1
      .prepare("SELECT from_text, to_text FROM registration_entry WHERE id = 're-moved'")
      .first(),
    { from_text: "Deleted account", to_text: "Stays Person (stays@example.com)" },
  );
  const marked = await d1
    .prepare(
      "SELECT id FROM registration WHERE edition_id = 'ed-gone' AND account_deleted_at IS NOT NULL",
    )
    .all<{ id: string }>();
  assert.deepEqual(marked.results, [{ id: "rg-gone" }]);

  const { getRetention } = await import("../app/lib/data-access");
  const retention = getRetention({ DB: d1 } as unknown as Env);
  const row = () =>
    d1
      .prepare(
        "SELECT first_name, last_name, email, institution, badge_name, admin_note, check_in_code, category_label, total_cents, payment_status FROM registration WHERE id = 'rg-gone'",
      )
      .first();

  // Seven years is the setting a new site starts with: six years on, the record still names the person.
  assert.equal((await retention.prune(yearsOn(6))).blanked, 0);
  assert.equal(((await row()) as { email: string }).email, "departed@example.com");

  await d1
    .prepare(
      "INSERT INTO registration_entry (id, registration_id, edition_id, kind, amount_cents, currency, from_text, to_text, note, created_at) VALUES ('re-gone', 'rg-gone', 'ed-gone', 'transfer', 0, 'usd', 'Gone Person', 'New Person', 'asked by phone', 1), ('re-waived', 'rg-gone', 'ed-gone', 'waiver', 0, 'usd', NULL, NULL, 'Refunded without a change of price', 1)",
    )
    .run();
  const words = () =>
    d1
      .prepare("SELECT from_text, to_text, note FROM registration_entry WHERE id = 're-gone'")
      .first();

  // With the setting at five, the same night blanks it; what was registered for and paid stays.
  await d1
    .prepare(
      "INSERT INTO platform_settings (id, deleted_record_years, created_at, updated_at) VALUES ('default', 5, 1, 1) ON CONFLICT (id) DO UPDATE SET deleted_record_years = 5",
    )
    .run();
  // A fault on the ledger leaves the registration due, so the next night clears both.
  await d1
    .prepare(
      "CREATE TRIGGER fault BEFORE UPDATE ON registration_entry BEGIN SELECT RAISE(ABORT, 'fault'); END",
    )
    .run();
  await assert.rejects(retention.prune(yearsOn(6)));
  assert.equal(((await row()) as { email: string }).email, "departed@example.com");
  await d1.prepare("DROP TRIGGER fault").run();
  assert.equal((await retention.prune(yearsOn(6))).blanked, 1);
  assert.deepEqual(await words(), { from_text: null, to_text: null, note: null });
  // The note the refund figures are counted by names no one, so it stays.
  const waived = await d1
    .prepare("SELECT note FROM registration_entry WHERE id = 're-waived'")
    .first<{ note: string | null }>();
  assert.equal(waived?.note, REFUND_WAIVER_NOTE);
  assert.deepEqual(await row(), {
    first_name: "Deleted",
    last_name: "account",
    email: "removed-rg-gone@deleted.invalid",
    institution: null,
    badge_name: null,
    admin_note: null,
    check_in_code: null,
    category_label: "Faculty",
    total_cents: 13000,
    payment_status: "paid",
  });
  // A second run finds nothing left to blank, and someone who kept their account is never touched.
  assert.equal((await retention.prune(yearsOn(6))).blanked, 0);
  const stays = await d1
    .prepare("SELECT first_name, email FROM registration WHERE id = 'rg-stays'")
    .first();
  assert.deepEqual(stays, { first_name: "Stays", email: "stays@example.com" });
});
