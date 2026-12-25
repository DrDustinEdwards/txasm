import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError } from "../app/lib/data-access";
import { sendDeliverable } from "../app/lib/deliverability.server";
import { liftSuppression, syncSuppressions } from "../app/lib/suppression-sync.server";
import { openTestData } from "./d1";

// An address Cloudflare refuses (a hard bounce or a spam complaint) is marked undeliverable, never mailed again, and
// cleared by someone with the People area. Soft bounces are never marked.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const plain: Actor = { userId: "u-plain", grants: [] } as Actor;

const sent: string[] = [];
let refuse = new Set<string>();
const binding = {
  async send(message: { to: string }) {
    if (refuse.has(message.to))
      throw Object.assign(new Error("suppressed"), { code: "E_RECIPIENT_SUPPRESSED" });
    sent.push(message.to);
    return { messageId: "m" };
  },
};
let env: Env;
const mail = (to: string) => ({ to, subject: "Hello", text: "Hello" });

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  env = {
    DB: db,
    EMAIL_ENABLED: "true",
    EMAIL_FROM: "no-reply@example.org",
    SEND_EMAIL: binding,
  } as unknown as Env;
  await db.batch([
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p1', 'Ana Quill', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p2', 'Ben Marsh', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, verified, preferred, created_at) VALUES ('e1', 'p1', 'ana@example.org', 1, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, verified, preferred, created_at) VALUES ('e2', 'p1', 'ana.work@example.org', 1, 0, 2)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, verified, preferred, created_at) VALUES ('e3', 'p2', 'ben@example.org', 1, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, verified, preferred, created_at) VALUES ('e4', 'p2', 'ben.old@example.org', 0, 0, 2)",
    ),
  ]);
});
after(() => mf.dispose());

const suppressionList = (rows: { email: string; reason: string }[]) =>
  (async (url: URL | string | Request) => {
    const reason = new URL(String(url)).searchParams.get("reason");
    return Response.json({
      success: true,
      result: rows.filter((r) => r.reason === reason),
      result_info: { next_cursor: null },
    });
  }) as unknown as typeof fetch;
const syncEnv = () =>
  ({ ...env, CLOUDFLARE_ACCOUNT_ID: "acct", EMAIL_SUPPRESSIONS_TOKEN: "tok" }) as unknown as Env;

test("a hard bounce on the suppression list marks the address, and a soft bounce does not", async () => {
  const result = await syncSuppressions(
    syncEnv(),
    suppressionList([
      { email: "Ana@Example.org", reason: "hard_bounce" },
      { email: "ben.old@example.org", reason: "soft_bounce" },
      { email: "stranger@example.org", reason: "hard_bounce" },
    ]),
  );
  assert.deepEqual(result, { read: 2, marked: 1, truncated: false });
  const marked = await db.prepare("SELECT email, reason FROM undeliverable_address").all();
  assert.deepEqual(marked.results, [{ email: "ana@example.org", reason: "hard_bounce" }]);
});

test("a spam complaint marks the address", async () => {
  const result = await syncSuppressions(
    syncEnv(),
    suppressionList([{ email: "ben@example.org", reason: "complaint" }]),
  );
  assert.equal(result?.marked, 1);
  const row = await db
    .prepare("SELECT reason FROM undeliverable_address WHERE email = 'ben@example.org'")
    .first<{ reason: string }>();
  assert.equal(row?.reason, "complaint");
});

test("the sync does nothing, and says so, without its account id and token", async () => {
  assert.equal(await syncSuppressions(env, suppressionList([])), null);
});

test("sending skips a marked address and mails the person's other verified address", async () => {
  sent.length = 0;
  const outcome = await sendDeliverable(env, mail("ana@example.org"));
  assert.equal(outcome.sent, true);
  assert.deepEqual(sent, ["ana.work@example.org"]);
});

test("sending to a marked address with no other verified address sends nothing", async () => {
  sent.length = 0;
  const outcome = await sendDeliverable(env, mail("ben@example.org"));
  assert.deepEqual(outcome.sent === false && outcome.code, "undeliverable");
  assert.deepEqual(sent, []);
});

test("a marked address somebody only typed on their record is not mailed to them", async () => {
  await db.batch([
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p9', 'Ty Pist', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, source, verified, preferred, created_at) VALUES ('e8', 'p9', 'typist@example.org', 'account', 1, 1, 1), ('e9', 'p9', 'owner@example.org', 'account', 0, 0, 2)",
    ),
  ]);
  await da.undeliverable.mark("owner@example.org", "hard_bounce");
  assert.equal(await da.undeliverable.usable("owner@example.org"), null);
});

test("a send the service refuses as suppressed marks the address", async () => {
  refuse = new Set(["ana.work@example.org"]);
  const outcome = await sendDeliverable(env, mail("ana.work@example.org"));
  assert.equal(outcome.sent === false && outcome.code, "E_RECIPIENT_SUPPRESSED");
  const row = await db
    .prepare("SELECT reason FROM undeliverable_address WHERE email = 'ana.work@example.org'")
    .first<{ reason: string }>();
  assert.equal(row?.reason, "suppressed");
  // Now both of Ana's addresses are marked: nothing goes out.
  sent.length = 0;
  const again = await sendDeliverable(env, mail("ana@example.org"));
  assert.equal(again.sent === false && again.code, "undeliverable");
  assert.deepEqual(sent, []);
  refuse = new Set();
});

test("the person page lists the marked addresses with the date", async () => {
  const detail = await da.people.get(admin, "p1");
  assert.deepEqual(
    detail.emails.map((e) => [e.email, e.undeliverable?.reason ?? null]),
    [
      ["ana@example.org", "hard_bounce"],
      ["ana.work@example.org", "suppressed"],
    ],
  );
  assert.ok(detail.emails.every((e) => e.undeliverable?.createdAt instanceof Date));
});

test("a person without the People area cannot clear a mark", async () => {
  const id = (await da.undeliverable.among(["ben@example.org"])).get("ben@example.org")
    ?.id as string;
  await assert.rejects(da.undeliverable.clear(plain, id), ForbiddenError);
  assert.equal((await da.undeliverable.among(["ben@example.org"])).size, 1);
});

test("an admin clears a mark, and the address is mailed again", async () => {
  const id = (await da.undeliverable.among(["ben@example.org"])).get("ben@example.org")
    ?.id as string;
  await da.undeliverable.clear(admin, id);
  assert.equal((await da.undeliverable.among(["ben@example.org"])).size, 0);
  sent.length = 0;
  assert.equal((await sendDeliverable(env, mail("ben@example.org"))).sent, true);
  assert.deepEqual(sent, ["ben@example.org"]);
});

test("a list longer than one run reads is reported as unfinished", async () => {
  const endless = (async () =>
    Response.json({
      success: true,
      result: [],
      result_info: { next_cursor: "more" },
    })) as unknown as typeof fetch;
  const result = await syncSuppressions(syncEnv(), endless);
  assert.equal(result?.truncated, true);
});

test("clearing a mark takes the address off Cloudflare's list first", async () => {
  await da.undeliverable.markKnown([{ email: "ben@example.org", reason: "hard_bounce" }]);
  const id = (await da.undeliverable.among(["ben@example.org"])).get("ben@example.org")
    ?.id as string;
  const calls: string[] = [];
  const cloudflare = (async (url: URL | string | Request, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${String(url)}`);
    if (init?.method === "DELETE") return Response.json({ success: true });
    return Response.json({
      success: true,
      result: [{ id: "s1", email: "ben@example.org", read_only: false }],
    });
  }) as unknown as typeof fetch;
  await da.undeliverable.clear(admin, id, (email) => liftSuppression(syncEnv(), email, cloudflare));
  assert.equal((await da.undeliverable.among(["ben@example.org"])).size, 0);
  assert.equal(calls.length, 2);
  assert.match(calls[0], /^GET .*suppressions\?email=ben%40example\.org$/);
  assert.match(calls[1], /^DELETE .*suppressions\/s1$/);
});

test("an entry only Cloudflare can lift keeps the mark", async () => {
  await da.undeliverable.markKnown([{ email: "ben@example.org", reason: "hard_bounce" }]);
  const id = (await da.undeliverable.among(["ben@example.org"])).get("ben@example.org")
    ?.id as string;
  const readOnly = (async () =>
    Response.json({
      success: true,
      result: [{ id: "s2", email: "ben@example.org", read_only: true }],
    })) as unknown as typeof fetch;
  await assert.rejects(
    da.undeliverable.clear(admin, id, (email) => liftSuppression(syncEnv(), email, readOnly)),
    /only its support can lift it/,
  );
  assert.equal((await da.undeliverable.among(["ben@example.org"])).size, 1);
});

test("an address stored with capitals is still marked and skipped", async () => {
  await db.batch([
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p3', 'Cara Fenn', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, verified, preferred, created_at) VALUES ('e5', 'p3', 'Cara@Example.org', 1, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, verified, preferred, created_at) VALUES ('e6', 'p3', 'Cara.Lab@Example.org', 1, 0, 2)",
    ),
  ]);
  const result = await syncSuppressions(
    syncEnv(),
    suppressionList([{ email: "cara@example.org", reason: "hard_bounce" }]),
  );
  assert.equal(result?.marked, 1);
  sent.length = 0;
  assert.equal((await sendDeliverable(env, mail("Cara@Example.org"))).sent, true);
  assert.deepEqual(sent, ["Cara.Lab@Example.org"]);
  const detail = await da.people.get(admin, "p3");
  assert.deepEqual(
    detail.emails.map((e) => [e.email, e.undeliverable?.reason ?? null]),
    [
      ["Cara@Example.org", "hard_bounce"],
      ["Cara.Lab@Example.org", null],
    ],
  );
});

test("a refused delete at Cloudflare keeps the mark", async () => {
  await da.undeliverable.markKnown([{ email: "ben@example.org", reason: "hard_bounce" }]);
  const id = (await da.undeliverable.among(["ben@example.org"])).get("ben@example.org")
    ?.id as string;
  const refusing = (async (_url: URL | string | Request, init?: RequestInit) =>
    init?.method === "DELETE"
      ? new Response("{}", { status: 403 })
      : Response.json({
          success: true,
          result: [{ id: "s3", email: "ben@example.org", read_only: false }],
        })) as unknown as typeof fetch;
  await assert.rejects(
    da.undeliverable.clear(admin, id, (email) => liftSuppression(syncEnv(), email, refusing)),
    /answered 403/,
  );
  assert.equal((await da.undeliverable.among(["ben@example.org"])).size, 1);
});
