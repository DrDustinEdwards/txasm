import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { notifyMessage } from "../app/lib/decision-words";
import { notifyAbstract } from "../app/lib/notify.server";
import { loggedDecisionSender, remindOpenWork } from "../app/lib/outreach.server";
import { insertUser, openTestData } from "./d1";

// Who a batch really mails and what its log says: each person once, however the click goes; never a deleted account's
// placeholder address; and the log names the address the mail went to.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let env: Env;
let refuse = false;
const sent: string[] = [];
const ED = "ed-b";
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: ED }] } as Actor;
const edition = { id: ED, name: "Sample meeting", reviewDeadline: null };
const remind = (data = da) => remindOpenWork(env, data, chair, edition, "reviewer", "");
const log = async () =>
  (await da.emailLog.list(chair, ED)).map((row) => [row.toEmail, row.outcome, row.detail]).sort();

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  env = {
    DB: db,
    BETTER_AUTH_URL: "https://example.org",
    EMAIL_ENABLED: "true",
    EMAIL_FROM: "no-reply@example.org",
    SEND_EMAIL: {
      send: async (mail: { to: string }) => {
        if (refuse) throw Object.assign(new Error("down"), { code: "E_DOWN" });
        sent.push(mail.to);
      },
    },
  } as unknown as Env;
  const run = (sql: string) => db.prepare(sql);
  await db.batch([
    insertUser(db, "u-chair"),
    insertUser(db, "u-r1", "r1@example.com"),
    insertUser(db, "u-r2", "r2@example.com"),
    insertUser(db, "deleted-u", "deleted-u@deleted.invalid"),
    run(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-b', 'spring-2027', 'Sample meeting', 'spring', 2027, 'review', 1, 1)",
    ),
    run(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('b1', 'ed-b', 'deleted-u', 'One', 'under_review', 1, 1)",
    ),
    run(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g1', 'u-r1', 'reviewer', 'ed-b', 'active', 1), ('g2', 'u-r2', 'reviewer', 'ed-b', 'active', 1)",
    ),
    run(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('ra1', 'ed-b', 'b1', 'u-r1', 1, 1), ('ra2', 'ed-b', 'b1', 'u-r2', 1, 1)",
    ),
  ]);
});
after(() => mf.dispose());
beforeEach(async () => {
  sent.length = 0;
  refuse = false;
  await db.prepare("DELETE FROM sent_email").run();
});

test("two clicks at the same moment mail each person once", async () => {
  const clicks = await Promise.all([remind(), remind()]);
  assert.deepEqual([...sent].sort(), ["r1@example.com", "r2@example.com"]);
  const count = (pattern: RegExp) =>
    clicks.reduce((sum, click) => sum + Number(click.summary.match(pattern)?.[1] ?? 0), 0);
  assert.equal(count(/Emailed (\d+)/), 2);
  assert.equal(count(/(\d+) skipped/), 2);
  assert.deepEqual(await log(), [
    ["r1@example.com", "sent", null],
    ["r2@example.com", "sent", null],
  ]);
});

test("a click that dies after a send leaves that person claimed, so the next click mails only the rest", async () => {
  const dies = {
    ...da,
    emailLog: { ...da.emailLog, settle: () => Promise.reject(new Error("D1 is down")) },
  };
  await assert.rejects(remind(dies), /D1 is down/);
  assert.equal(sent.length, 1);
  await remind();
  assert.deepEqual([...sent].sort(), ["r1@example.com", "r2@example.com"]);
  assert.deepEqual((await log()).map(([, outcome]) => outcome).sort(), ["sending", "sent"]);
});

test("a send that failed is tried again by the next click", async () => {
  refuse = true;
  assert.match((await remind()).summary, /2 could not be sent/);
  assert.deepEqual((await log())[0].slice(0, 2), ["r1@example.com", "failed"]);
  refuse = false;
  assert.match((await remind()).summary, /Emailed 2/);
});

test("the log names the address the mail went to, and that person is not mailed again", async () => {
  await db.batch([
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p1', 'Rita', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, verified, preferred, created_at) VALUES ('e1', 'p1', 'r1@example.com', 1, 1, 1), ('e2', 'p1', 'r1.new@example.com', 1, 0, 2)",
    ),
    db.prepare(
      "INSERT INTO undeliverable_address (id, email, reason, created_at) VALUES ('x1', 'r1@example.com', 'hard_bounce', 1)",
    ),
  ]);
  await remind();
  await remind();
  assert.deepEqual([...sent].sort(), ["r1.new@example.com", "r2@example.com"]);
  assert.deepEqual(await log(), [
    ["r1.new@example.com", "sent", null],
    ["r2@example.com", "sent", null],
  ]);
});

test("a deleted account's placeholder address is never mailed, and a release does not count it as failed", async () => {
  await notifyAbstract(env, "b1", "withdrawn");
  assert.deepEqual(await log(), [["deleted-u@deleted.invalid", "failed", "no_mailbox"]]);
  await db
    .prepare(
      "INSERT INTO decision (id, edition_id, abstract_id, decided_by_id, outcome, notify_state, decided_at, created_at, updated_at) VALUES ('d1', 'ed-b', 'b1', 'u-chair', 'reject', 'none', 1, 1, 1)",
    )
    .run();
  const release = () =>
    da.decisions.releaseDecisions(chair, ED, loggedDecisionSender(env, da, chair, ED));
  const first = await release();
  assert.deepEqual([first.released, first.failed], [1, 0]);
  assert.equal((await release()).failed, 0);
  assert.deepEqual(sent, []);
  const row = await db
    .prepare("SELECT notify_state FROM decision WHERE id = 'd1'")
    .first<{ notify_state: string }>();
  assert.equal(row?.notify_state, "in_app");
  assert.match(notifyMessage({ sent: false, code: "no_mailbox" }), /account was deleted/);
});
