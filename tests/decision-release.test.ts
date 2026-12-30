import { after, beforeEach, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { resetDb } from "@dustinedwards/devkit/d1";
import type { Actor } from "../app/lib/data-access";
import type { SendDecision } from "../app/lib/data-access/decision-release";
import { isUntold, releaseMessage } from "../app/lib/decision-words";
import { loggedDecisionSender } from "../app/lib/outreach.server";
import { insertUser, openTestData } from "./d1";
import { actingBefore, withdrawingBefore } from "./racing-db";

// Releasing decisions while other chairs work: what is released is what was read, each author is mailed once, and
// clearing undoes a release and nothing else. Every test starts from two fresh submitted abstracts, x1 and x2.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const chair = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed" }] } as Actor;
const author = { userId: "u-sub", grants: [] } as unknown as Actor;

const accept = (abstractId: string, presentationType: "oral" | "poster" = "oral") =>
  da.decisions.setDecision(chair, { abstractId, outcome: "accept", presentationType });
const row = (id: string) =>
  db
    .prepare(
      "SELECT a.status, a.format, d.outcome, d.notify_state AS told, r.abstract_id IS NOT NULL AS released FROM abstract a LEFT JOIN decision d ON d.abstract_id = a.id LEFT JOIN decision_release r ON r.abstract_id = a.id WHERE a.id = ?",
    )
    .bind(id)
    .first<Record<string, unknown>>();
const items = async (id: string) =>
  (await db.prepare("SELECT id FROM program_item WHERE abstract_id = ?").bind(id).all()).results
    .length;
const release = (send: SendDecision) => da.decisions.releaseDecisions(chair, "ed", send);
const sent = async () => ({ sent: true as const });

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
});

beforeEach(async () => {
  await resetDb(db);
  await db.batch([
    insertUser(db, "u-sub"),
    insertUser(db, "u-chair"),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed', 'spring-2027', 'Meeting', 'spring', 2027, 'decisions', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO program_session (id, edition_id, title, sort_order, created_at, updated_at) VALUES ('s1', 'ed', 'Talks', 0, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, level, submitted_at, created_at, updated_at) VALUES ('x1', 'ed', 'u-sub', 'One', 'submitted', 'graduate', 2, 1, 1), ('x2', 'ed', 'u-sub', 'Two', 'submitted', 'graduate', 1, 1, 1)",
    ),
  ]);
});

after(() => mf.dispose());

test("an abstract withdrawn between the check and the write gets no decision", async () => {
  // A trigger stands in for the author who withdraws in that moment.
  await db.exec(
    "CREATE TRIGGER withdrawn_meanwhile BEFORE INSERT ON decision BEGIN UPDATE abstract SET status = 'withdrawn' WHERE id = NEW.abstract_id; END",
  );
  try {
    await assert.rejects(
      da.decisions.setDecision(chair, { abstractId: "x1", outcome: "reject" }),
      /Only a submitted abstract/,
    );
  } finally {
    await db.exec("DROP TRIGGER withdrawn_meanwhile");
  }
  const left = await db.prepare("SELECT COUNT(*) AS n FROM decision").first<{ n: number }>();
  assert.equal(left?.n, 0);
});

test("a decision changed or cleared during a release is not released, and its author is not mailed", async () => {
  for (const change of ["reject", "clear"]) {
    await accept("x1");
    await accept("x2");
    const mailed: string[] = [];
    const result = await release(async (mail) => {
      mailed.push(mail.title);
      const other = mail.title === "One" ? "x2" : "x1";
      if (change === "clear") await da.decisions.clearDecision(chair, other);
      else await da.decisions.setDecision(chair, { abstractId: other, outcome: "reject" });
      return { sent: true };
    });
    assert.equal(mailed.length, 1, change);
    assert.deepEqual([result.released, result.changed, result.failed], [1, 1, 0]);
    const left = mailed[0] === "One" ? "x2" : "x1";
    assert.deepEqual(await row(left), {
      status: "submitted",
      format: null,
      outcome: change === "clear" ? null : "reject",
      told: change === "clear" ? null : "none",
      released: 0,
    });
    if (change === "reject") {
      for (const id of ["x1", "x2"]) await da.decisions.clearDecision(chair, id);
    }
  }
});

test("releases and notices that overlap mail each author once", async () => {
  await accept("x1");
  await accept("x2");
  const mailed: string[] = [];
  const again: unknown[] = [];
  const send: SendDecision = async (mail) => {
    mailed.push(mail.title);
    // While this mail is going out, another chair releases and presses Notify Author Again.
    if (mailed.length === 1) {
      again.push(await release(send));
      const id = mail.title === "One" ? "x1" : "x2";
      await assert.rejects(da.decisions.notifyAuthor(chair, id, send), /being notified now/);
    }
    return { sent: true };
  };
  const results = [await release(send), again[0] as Awaited<ReturnType<typeof release>>];
  assert.deepEqual(mailed.sort(), ["One", "Two"]);
  assert.equal(results[0].released + results[1].released, 2);
  assert.ok(results.every((r) => r.failed + r.unreleased + r.changed === 0));
  assert.equal((await row("x1"))?.told, "emailed");
  // Pressed later, it is sent again.
  await da.decisions.notifyAuthor(chair, "x1", send);
  assert.equal(mailed.length, 3);
  // Posted to another meeting's page, the abstract is not found and nothing is sent.
  await assert.rejects(da.decisions.notifyAuthor(chair, "x1", send, "another-meeting"), {
    name: "NotFoundError",
  });
  assert.equal(mailed.length, 3);
});

test("an author another run has just mailed is skipped, not mailed again", async () => {
  await accept("x1");
  await accept("x2");
  await release(async () => ({ sent: false, code: "E_DOWN" }));
  const mailed: string[] = [];
  const send: SendDecision = async (mail) => {
    mailed.push(mail.title);
    if (mailed.length === 1) await release(send);
    return { sent: true };
  };
  assert.equal((await release(send)).told, 1);
  assert.deepEqual(mailed.sort(), ["One", "Two"]);
});

test("of two sends that reach the claim together, the one that loses it mails nothing", async () => {
  await accept("x1");
  await release(async () => ({ sent: false, code: "E_DOWN" }));
  // Another chair's send takes the claim just before this one's own claim is written.
  const racing = actingBefore(db, /update "decision" set "notify_state"/i, () =>
    db
      .prepare("UPDATE decision SET notify_state = 'in_app', notified_at = ?")
      .bind(Date.now())
      .run(),
  );
  const mailed: string[] = [];
  const told = racing.decisions.notifyAuthor(chair, "x1", async (mail) => {
    mailed.push(mail.title);
    return { sent: true };
  });
  await assert.rejects(told, /being notified now/);
  assert.deepEqual(mailed, []);
});

test("a failed send gives the claim back, and a failed sent-mail log does not", async () => {
  await accept("x1");
  assert.equal((await release(async () => ({ sent: false, code: "E_DOWN" }))).failed, 1);
  assert.equal((await row("x1"))?.told, "none");
  const env = { DB: db, BETTER_AUTH_URL: "https://example.org", EMAIL_ENABLED: "false" };
  const broken = {
    ...da,
    emailLog: { ...da.emailLog, record: () => Promise.reject(new Error("log down")) },
  };
  const outcome = await loggedDecisionSender(
    env as unknown as Env,
    broken as typeof da,
    chair,
    "ed",
  )({
    to: "u-sub@example.com",
    meetingName: "Meeting",
    meetingSlug: "spring-2027",
    title: "One",
    outcome: "accept",
    presentationType: "oral",
    message: null,
  });
  assert.equal(outcome.sent, false);
});

test("a send that stopped part way is mailed by the next release, once it is no longer going", async () => {
  await accept("x1");
  let started = () => {};
  const sending = new Promise<void>((resolve) => (started = resolve));
  void release(() => {
    started();
    return new Promise(() => {});
  });
  await sending;
  const [going] = (await da.decisions.listForEdition(chair, "ed")).filter((a) => a.decision);
  assert.equal(isUntold(going), false);
  assert.equal((await release(sent)).told, 0);
  await db.prepare("UPDATE decision SET notified_at = notified_at - 180000").run();
  const [stopped] = (await da.decisions.listForEdition(chair, "ed")).filter((a) => a.decision);
  assert.equal(isUntold(stopped), true);
  assert.equal((await release(sent)).told, 1);
  assert.equal((await row("x1"))?.told, "emailed");
});

test("a withdrawn abstract's decision is not mailed", async () => {
  await accept("x1");
  await release(sent);
  await da.abstracts.withdraw(author, "x1");
  await assert.rejects(da.decisions.notifyAuthor(chair, "x1", sent), /withdrew/);
});

test("clearing a released acceptance takes the talk off the program", async () => {
  await accept("x1");
  await release(sent);
  await da.programItems.addAbstract(chair, { sessionId: "s1", abstractId: "x1" });
  await da.decisions.clearDecision(chair, "x1");
  assert.equal(await items("x1"), 0);
  assert.deepEqual([(await row("x1"))?.status, (await row("x1"))?.format], ["submitted", null]);
  await accept("x1", "poster");
  await release(sent);
  const item = await da.programItems.addAbstract(chair, { sessionId: "s1", abstractId: "x1" });
  assert.equal(item.kind, "poster");
});

test("clearing a staged decision leaves an accepted abstract, its format, and its slot as they were", async () => {
  await db
    .prepare("UPDATE abstract SET status = 'accepted', format = 'oral' WHERE id = 'x1'")
    .run();
  await da.programItems.addAbstract(chair, { sessionId: "s1", abstractId: "x1" });
  await accept("x1", "poster");
  await da.decisions.clearDecision(chair, "x1");
  assert.deepEqual(await row("x1"), {
    status: "accepted",
    format: "oral",
    outcome: null,
    told: null,
    released: 0,
  });
  assert.equal(await items("x1"), 1);
});

test("clearing a decision does not undo a withdrawal that lands first", async () => {
  await accept("x1");
  await release(sent);
  const racing = withdrawingBefore(db as unknown as D1Database, /never/, "x1");
  await racing.decisions.clearDecision(chair, "x1");
  assert.equal((await row("x1"))?.status, "withdrawn");
});

test("the book says when an entry's level, format, or topic no longer fits its section", async () => {
  await accept("x1");
  await accept("x2");
  await release(sent);
  const book = await da.books.generate(chair, "ed");
  assert.deepEqual([book.includedCount, book.misplacedCount], [2, 0]);
  await da.decisions.clearDecision(chair, "x1");
  const cleared = await da.books.get(chair, "ed");
  assert.deepEqual([cleared?.includedCount, cleared?.droppedCount], [1, 1]);
  await accept("x1", "poster");
  await release(sent);
  await da.abstracts.update(chair, "x2", { level: "undergraduate" });
  const moved = await da.books.get(chair, "ed");
  assert.deepEqual([moved?.includedCount, moved?.droppedCount, moved?.misplacedCount], [2, 0, 2]);
  assert.equal((await da.books.generate(chair, "ed")).misplacedCount, 0);
});

test("the Decisions page tells a failed release from a failed email, and offers the email again", () => {
  const counts = { released: 3, told: 1, unreleased: 1, failed: 2, changed: 1, held: 0 };
  const text = releaseMessage({ ...counts, firstError: "E_DOWN" }, true);
  assert.match(text, /Released 3\. Emailed 1\. 1 could not be released\. 2 could not be emailed\./);
  assert.match(text, /1 changed during the release and was left as is\. First error: E_DOWN$/);
  const untold = (state: string, more = {}) =>
    isUntold({
      status: "accepted",
      own: false,
      decision: { released: true, notifyState: state, notifiedAt: null },
      ...more,
    });
  assert.equal(untold("none"), true);
  assert.equal(untold("emailed"), false);
  assert.equal(untold("none", { status: "withdrawn" }), false);
  assert.equal(untold("none", { own: true }), false);
});
