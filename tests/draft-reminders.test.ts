import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError } from "../app/lib/data-access";
import { remindOpenWork } from "../app/lib/outreach.server";
import { openTestData } from "./d1";

// The chair's reminder to authors who have a draft and have not submitted it: who gets it, what it says, and its log.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
const env = { BETTER_AUTH_URL: "https://example.org" } as unknown as Env;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-d" }] } as Actor;
const otherChair: Actor = {
  userId: "u-other",
  grants: [{ role: "chair", editionId: "ed-x" }],
} as Actor;
const deadline = new Date("2099-03-02T05:59:00Z");
const edition = {
  id: "ed-d",
  name: "Sample meeting",
  reviewDeadline: null,
  submissionDeadline: deadline,
};
const DUE = "March 1, 2099, 11:59 PM CST";

function mailer() {
  const sent: Array<{ to: string; subject: string; text: string }> = [];
  const on = {
    ...env,
    DB: db,
    EMAIL_ENABLED: "true",
    EMAIL_FROM: "no-reply@example.org",
    SEND_EMAIL: { send: async (m: (typeof sent)[number]) => void sent.push(m) },
  } as unknown as Env;
  return { sent, on };
}

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  const user = (id: string, email: string, name: string) =>
    db
      .prepare("INSERT INTO user (id, email, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
      .bind(id, email, name);
  const draft = (
    id: string,
    submitter: string,
    title: string,
    over: { edition?: string; status?: string; body?: string; enteredBy?: string } = {},
  ) =>
    db
      .prepare(
        "INSERT INTO abstract (id, edition_id, submitter_id, title, status, body_text, entered_by_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1)",
      )
      .bind(
        id,
        over.edition ?? "ed-d",
        submitter,
        title,
        over.status ?? "draft",
        over.body ?? null,
        over.enteredBy ?? null,
      );
  await db.batch([
    user("u-chair", "chair@example.com", "Chair"),
    user("u-other", "other@example.com", "Other"),
    user("u-one", "one@example.com", "Olive One"),
    user("u-two", "two@example.com", "Theo Two"),
    user("u-blank", "blank@example.com", "Blank"),
    user("u-done", "done@example.com", "Done"),
    user("u-else", "else@example.com", "Elsewhere"),
    user("u-entered", "entered@example.com", "Entered"),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-d', 'spring-2099', 'Sample meeting', 'spring', 2099, 'submission_open', 1, 1), ('ed-x', 'fall-2099', 'Other meeting', 'fall', 2099, 'submission_open', 1, 1)",
    ),
    db.prepare("UPDATE edition SET submission_deadline = ?").bind(deadline.getTime()),
    draft("d1", "u-one", "Phage <em>ecology</em>"),
    draft("d2", "u-two", "", { body: "<p>Methods so far.</p>" }),
    draft("d3", "u-two", "Second draft"),
    draft("d4", "u-blank", ""),
    draft("d5", "u-done", "Sent in", { status: "submitted" }),
    draft("d6", "u-done", "Taken back", { status: "withdrawn" }),
    draft("d7", "u-else", "Other meeting", { edition: "ed-x" }),
    draft("d8", "u-entered", "Entered for them", { enteredBy: "u-chair" }),
  ]);
});
after(() => mf.dispose());

test("the reminder is for authors whose own draft of this meeting holds something", async () => {
  const work = await da.reminders.openDrafts(chair, "ed-d");
  assert.deepEqual(
    work.map((w) => [w.email, w.open.map((o) => o.abstractId)]),
    // Not the blank draft, the submitted or withdrawn one, the other meeting's, or the one an organizer started.
    [
      ["one@example.com", ["d1"]],
      ["two@example.com", ["d2", "d3"]],
    ],
  );
});

test("only a chair of the meeting sees or sends draft reminders", async () => {
  await assert.rejects(da.reminders.openDrafts(otherChair, "ed-d"), ForbiddenError);
  await assert.rejects(
    da.reminders.openDrafts({ userId: "u-one", grants: [] } as Actor, "ed-d"),
    ForbiddenError,
  );
  const { sent, on } = mailer();
  await assert.rejects(remindOpenWork(on, da, otherChair, edition, "author", ""), ForbiddenError);
  assert.equal(sent.length, 0);
});

test("nobody is chosen outside the submission window", async () => {
  const set = (status: string, opens: number | null, closes: number) =>
    db
      .prepare(
        "UPDATE edition SET status = ?, submission_opens_at = ?, submission_deadline = ? WHERE id = 'ed-d'",
      )
      .bind(status, opens, closes)
      .run();
  const count = async () => (await da.reminders.openDrafts(chair, "ed-d")).length;
  await set("registration_open", null, deadline.getTime());
  assert.equal(await count(), 0);
  await set("review", null, deadline.getTime());
  assert.equal(await count(), 0);
  await set("submission_open", null, Date.now() - 120_000);
  assert.equal(await count(), 0);
  await set("submission_open", deadline.getTime() - 1, deadline.getTime());
  assert.equal(await count(), 0);
  const { sent, on } = mailer();
  assert.equal(
    (await remindOpenWork(on, da, chair, edition, "author", "")).summary,
    "Nobody to email.",
  );
  assert.equal(sent.length, 0);
  await set("submission_open", null, deadline.getTime());
  assert.equal(await count(), 2);
});

test("each author gets one mail with the draft, the deadline, and the way back, once in 12 hours", async () => {
  const { sent, on } = mailer();
  const first = await remindOpenWork(on, da, chair, edition, "author", "Please finish.");
  assert.equal(first.summary, "Emailed 2.");
  assert.deepEqual(
    sent.map((m) => [m.to, m.subject, m.text]),
    [
      [
        "one@example.com",
        "Your abstract draft for Sample meeting is not submitted",
        [
          "Please finish.",
          "Sample meeting: your abstract draft is saved but not submitted.",
          "- Phage ecology",
          `Submit by ${DUE}.`,
          "Continue My Draft: https://example.org/abstracts/d1/edit",
        ].join("\n\n"),
      ],
      [
        "two@example.com",
        "Your 2 abstract drafts for Sample meeting are not submitted",
        [
          "Please finish.",
          "Sample meeting: your 2 abstract drafts are saved but not submitted.",
          "- Untitled abstract",
          "- Second draft",
          `Submit by ${DUE}.`,
          "Open My Abstracts: https://example.org/my/abstracts",
        ].join("\n\n"),
      ],
    ],
  );
  const again = await remindOpenWork(on, da, chair, edition, "author", "");
  assert.equal(again.summary, "2 skipped, already emailed in the last 12 hours.");
  assert.equal(sent.length, 2);
  const log = await da.emailLog.list(chair, "ed-d", { kinds: ["draft_reminder"] });
  assert.deepEqual(log.map((r) => [r.toEmail, r.outcome]).sort(), [
    ["one@example.com", "sent"],
    ["two@example.com", "sent"],
  ]);
  assert.equal((await da.emailLog.lastRun(chair, "ed-d", "draft_reminder"))?.outcome, "sent");
});

test("a test meeting's draft reminder says it is a test", async () => {
  await db.prepare("DELETE FROM sent_email").run();
  await db.prepare("UPDATE edition SET is_test = 1 WHERE id = 'ed-d'").run();
  const { sent, on } = mailer();
  await remindOpenWork(on, da, chair, edition, "author", "");
  assert.equal(sent.length, 2);
  assert.ok(sent.every((m) => m.subject.startsWith("[Test] ")));
  assert.match(sent[0].text, /test meeting/i);
});
