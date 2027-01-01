import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor } from "../app/lib/data-access";
import { openTestData } from "./d1";

// The data layer's rules for a test meeting: who may make, flip, rename and delete one, what it is made from, and what a
// fee marked Real Payment may be.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chair = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-real" }] } as Actor;
const reader = { userId: "u-reader", grants: [] } as Actor;

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.org', 1, 1), ('u-chair', 'chair@example.org', 1, 1), ('u-reader', 'reader@example.org', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO platform_settings (id, org_name, short_name, created_at, updated_at) VALUES ('s', 'Example Society', 'Example', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-real', 'spring-2027', 'Spring 2027', 'spring', 2027, 'registration_open', 1, 1), ('ed-empty', 'fall-2027', 'Fall 2027', 'fall', 2027, 'draft', 1, 1)",
    ),
  ]);
  await da.registrationCategories.create(admin, "ed-real", {
    kind: "attendance",
    label: "Student",
    amountCents: 4550,
    earlyAmountCents: 3550,
    earlyUntil: new Date("2026-11-01T05:00:00Z"),
  });
  await db
    .prepare(
      "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('ac-1', 'ed-real', 'Virology', 1)",
    )
    .run();
});
after(() => mf.dispose());

const one = <T>(sql: string, ...binds: unknown[]) =>
  db
    .prepare(sql)
    .bind(...binds)
    .first<T>();

test("only an admin makes, links, renews or deletes a test meeting", async () => {
  await assert.rejects(da.testMeetings.create(chair));
  await assert.rejects(da.testMeetings.create(reader));
  const made = await da.testMeetings.create(admin);
  await assert.rejects(da.testMeetings.tokenFor(chair, made.id));
  await assert.rejects(da.testMeetings.renewToken(chair, made.id));
  await assert.rejects(da.testMeetings.remove(chair, made.id));
  await assert.rejects(da.testMeetings.mark(chair, "ed-empty"));
  await da.testMeetings.remove(admin, made.id);
});

test("a new test meeting is named from the settings, dated ahead, and made from the latest real meeting with fees", async () => {
  const now = new Date("2026-12-10T00:00:00Z");
  // A newer meeting nobody has set up yet has nothing to copy.
  await db
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-bare', 'fall-2029', 'Fall 2029', 'fall', 2029, 'draft', 1, 1)",
    )
    .run();
  const made = await da.testMeetings.create(admin, now);
  assert.equal(made.name, "Example Test Meeting");
  const row = (await one<Record<string, number | string>>(
    "SELECT * FROM edition WHERE id = ?",
    made.id,
  ))!;
  assert.equal(row.is_test, 1);
  // Dates land where a person would type them: a deadline at 11:59 PM Central.
  const stored = Number(row.submission_deadline);
  const due = new Date(stored > 1e11 ? stored : stored * 1000);
  assert.equal(
    due.toLocaleTimeString("en-US", { timeZone: "America/Chicago", timeStyle: "short" }),
    "11:59 PM",
  );
  assert.ok(
    Number(row.meeting_starts_at) > now.getTime() / 1000 - 1 ||
      Number(row.meeting_starts_at) > now.getTime() - 1,
  );
  const fees = await db
    .prepare(
      "SELECT label, description, amount_cents, early_amount_cents, early_until, real_payment FROM registration_category WHERE edition_id = ? ORDER BY sort_order",
    )
    .bind(made.id)
    .all<{
      label: string;
      description: string | null;
      amount_cents: number;
      early_amount_cents: number | null;
      early_until: number | null;
      real_payment: number;
    }>();
  const byLabel = Object.fromEntries(fees.results.map((fee) => [fee.label, fee]));
  assert.equal(byLabel["Student"].amount_cents, 4550);
  assert.equal(byLabel["Student"].early_amount_cents, 3550);
  assert.ok(byLabel["Student"].early_until! > now.getTime(), "the early price is still on");
  assert.equal(byLabel["Student"].real_payment, 0);
  assert.equal(byLabel["Real Payment Test"].amount_cents, 100);
  assert.equal(byLabel["Real Payment Test"].real_payment, 1);
  assert.equal(
    byLabel["Real Payment Test"].description,
    "For testing online payment. Not a real registration.",
  );
  const topics = await one<{ n: number }>(
    "SELECT count(*) AS n FROM abstract_category WHERE edition_id = ?",
    made.id,
  );
  assert.equal(topics?.n, 1);
  // A second one takes another seat, so each has its own address and link.
  const second = await da.testMeetings.create(admin, now);
  assert.notEqual(second.slug, made.slug);
  assert.notEqual(
    await da.testMeetings.tokenFor(admin, second.id),
    await da.testMeetings.tokenFor(admin, made.id),
  );
  await da.testMeetings.remove(admin, made.id);
  await da.testMeetings.remove(admin, second.id);
});

test("a meeting with a registration, payment or abstract cannot become a test meeting, and a test meeting never becomes real", async () => {
  await da.testMeetings.mark(admin, "ed-empty"); // empty: allowed
  assert.equal(
    (await one<{ t: number }>("SELECT is_test AS t FROM edition WHERE id = 'ed-empty'"))?.t,
    1,
  );
  await db
    .prepare("UPDATE edition SET is_test = 0, test_token = NULL WHERE id = 'ed-empty'")
    .run()
    .then(
      () => assert.fail("the database let a test meeting become real"),
      (error: Error) =>
        assert.match(String(error.message), /a test meeting never becomes a real meeting/),
    );
  // And it stayed one.
  assert.equal(
    (await one<{ t: number }>("SELECT is_test AS t FROM edition WHERE id = 'ed-empty'"))?.t,
    1,
  );
  for (const held of ["registration", "abstract", "payment"] as const) {
    const id = `ed-${held}`;
    await db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'registration_open', 1, 1)",
      )
      .bind(
        id,
        id,
        id,
        held === "registration" ? "fall" : "spring",
        held === "payment" ? 2032 : 2031,
      )
      .run();
    if (held === "registration") {
      const fee = await da.registrationCategories.create(admin, id, {
        kind: "attendance",
        label: "Any",
        amountCents: 0,
      });
      await da.registrations.register(reader, id, {
        categoryId: fee.id,
        firstName: "Zed",
        lastName: "Quill",
        email: "zed@example.org",
        photoOk: true,
      });
    } else if (held === "payment") {
      await db
        .prepare(
          "INSERT INTO payment (id, edition_id, payer_id, provider, provider_order_id, amount_cents, currency, status, created_at, updated_at) VALUES ('pay-held', ?, 'u-reader', 'paypal', 'O-H', 100, 'usd', 'created', 1, 1)",
        )
        .bind(id)
        .run();
    } else {
      await db
        .prepare(
          "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('ab-held', ?, 'u-reader', 'Title', 'draft', 1, 1)",
        )
        .bind(id)
        .run();
    }
    await assert.rejects(da.testMeetings.mark(admin, id), /cannot become a test meeting/);
    assert.equal(
      (await one<{ t: number }>("SELECT is_test AS t FROM edition WHERE id = ?", id))?.t,
      0,
    );
  }
  await db
    .prepare("UPDATE edition SET is_test = 0 WHERE id = 'ed-empty'")
    .run()
    .catch(() => undefined);
});

test("a real meeting cannot be deleted through the test-meeting delete, even by an admin", async () => {
  await assert.rejects(
    da.testMeetings.remove(admin, "ed-real"),
    /Only a test meeting can be deleted/,
  );
  assert.ok(await one("SELECT id FROM edition WHERE id = 'ed-real'"));
  // And the statement itself carries the guard: the same call finds nothing to delete for a real row.
  const source = await (
    await import("node:fs/promises")
  ).readFile(new URL("../app/lib/data-access/test-meetings.ts", import.meta.url), "utf8");
  assert.match(
    source,
    /delete\(schema\.edition\)\s*\.where\(\s*and\(\s*eq\(schema\.edition\.id, editionId\),\s*eq\(schema\.edition\.isTest, true\),\s*notExists\(tookMoney\),\s*\),\s*\)/,
  );
});

test("deleting a test meeting removes everything in it and says how much", async () => {
  const made = await da.testMeetings.create(admin);
  const fee = (await one<{ id: string }>(
    "SELECT id FROM registration_category WHERE edition_id = ? LIMIT 1",
    made.id,
  ))!.id;
  await da.registrations.register(reader, made.id, {
    categoryId: fee,
    firstName: "Zed",
    lastName: "Quill",
    email: "zed@example.org",
    photoOk: true,
  });
  await db
    .prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('ab-del', ?, 'u-reader', 'Title', 'submitted', 1, 1)",
    )
    .bind(made.id)
    .run();
  // Rows in the tables that keep a row when its meeting goes: they must go with a test meeting, not turn real.
  await db
    .prepare(
      "INSERT INTO document (id, category, status, source, title, edition_id, r2_key, slug, created_at, updated_at) VALUES ('doc-del', 'program', 'published', 'uploaded', 'Test Program', ?, 'k/doc-del.pdf', 'doc-del', 1, 1)",
    )
    .bind(made.id)
    .run();
  // A real payment taken in it keeps the meeting, and everything in it, until that record is gone.
  await db
    .prepare(
      "INSERT INTO payment (id, edition_id, payer_id, provider, is_test, provider_order_id, amount_cents, status, created_at, updated_at) VALUES ('pay-real', ?, 'u-reader', 'paypal', 1, 'o-real', 100, 'completed', 1, 1)",
    )
    .bind(made.id)
    .run();
  await assert.rejects(da.testMeetings.remove(admin, made.id), /took a real payment/);
  assert.notEqual(await one("SELECT id FROM document WHERE id = 'doc-del'"), null);
  await db.prepare("DELETE FROM payment WHERE id = 'pay-real'").run();
  const held = await da.testMeetings.remove(admin, made.id);
  assert.deepEqual(held.files, [{ r2Key: "k/doc-del.pdf", source: "uploaded" }]);
  assert.equal(await one("SELECT id FROM document WHERE id = 'doc-del'"), null);
  assert.deepEqual(
    { r: held.registrations, a: held.abstracts, p: held.payments },
    { r: 1, a: 1, p: 0 },
  );
  for (const table of [
    "registration",
    "abstract",
    "registration_category",
    "abstract_category",
    "rubric_criterion",
  ]) {
    const left = await one<{ n: number }>(
      `SELECT count(*) AS n FROM ${table} WHERE edition_id = ?`,
      made.id,
    );
    assert.equal(left?.n, 0, `${table} rows remain`);
  }
  assert.equal(await one("SELECT id FROM edition WHERE id = ?", made.id), null);
  // The real meeting is untouched.
  assert.ok(await one("SELECT id FROM registration_category WHERE edition_id = 'ed-real'"));
});

test("a fee marked Real Payment exists only in a test meeting, only an admin sets it, in the data layer and in the database", async () => {
  const made = await da.testMeetings.create(admin);
  const input = {
    kind: "attendance" as const,
    label: "Charged",
    amountCents: 100,
    realPayment: true,
  };
  await assert.rejects(da.registrationCategories.create(admin, "ed-real", input));
  // Someone who runs registrations for the meeting, but is not an admin, may not set it.
  const officer = { userId: "u-chair", grants: [], areas: ["registrations"] } as unknown as Actor;
  await assert.rejects(da.registrationCategories.create(officer, made.id, input));
  const fee = await da.registrationCategories.create(admin, made.id, input);
  assert.ok(fee.id);
  // Updating a real meeting's fee to Real Payment is refused too.
  const real = (await one<{ id: string }>(
    "SELECT id FROM registration_category WHERE edition_id = 'ed-real'",
  ))!.id;
  await assert.rejects(
    da.registrationCategories.update(admin, real, {
      kind: "attendance",
      label: "Student",
      amountCents: 4550,
      realPayment: true,
    }),
  );
  // The database refuses it even when the data layer is bypassed.
  await assert.rejects(
    db.prepare("UPDATE registration_category SET real_payment = 1 WHERE id = ?").bind(real).run(),
    /Real Payment/,
  );
  await da.testMeetings.remove(admin, made.id);
});

test("a mail from a test meeting says so in its subject and its first line, and a real meeting's mail does not", async () => {
  const { sendEmail, inTestMeeting } = await import("../app/lib/email.server");
  const sent: Array<{ subject: string; text: string; html: string }> = [];
  const env = {
    EMAIL_ENABLED: "true",
    EMAIL_FROM: "no-reply@example.org",
    SEND_EMAIL: { send: async (m: (typeof sent)[number]) => void sent.push(m) },
  } as unknown as Env;
  const mail = {
    to: "a@example.org",
    subject: "Registered for the meeting",
    text: "You are registered.",
  };
  await sendEmail(env, mail, { testMeeting: true });
  await sendEmail(env, mail);
  assert.equal(sent[0].subject, "[Test] Registered for the meeting");
  assert.equal(
    sent[0].text.split("\n")[0],
    "This message is from a test meeting. Nothing in it is real except a Real Payment Test charge.",
  );
  assert.equal(sent[1].subject, "Registered for the meeting");
  assert.doesNotMatch(sent[1].text, /test meeting/);
  assert.equal(inTestMeeting({ subject: "S", text: "T" }).subject, "[Test] S");
});
