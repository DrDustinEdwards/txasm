import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  FieldErrors,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import { emailRegistered, registeredAddresses } from "../app/lib/outreach.server";
import { openTestData } from "./d1";

// What an organizer does for a whole meeting or for one author: mail to everyone registered, reviewers assigned
// automatically, an abstract entered for its author; and what a co-author reads. The cases run in order on one database.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;

const role = (userId: string, name: string, editionId = "ed"): Actor =>
  ({ userId, grants: [{ role: name, editionId }] }) as Actor;
const member = (userId: string): Actor => ({ userId, grants: [] }) as Actor;
const chair = role("u-chair", "chair");
const officer = { userId: "u-officer", grants: [], areas: ["registrations"] } as Actor;
const run = (sql: string) => db.prepare(sql).run();

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  const user = (id: string) =>
    db.prepare(
      `INSERT INTO user (id, email, name, email_verified, created_at, updated_at) VALUES ('${id}', '${id}@example.com', '${id}', 1, 1, 1)`,
    );
  const abstract = (id: string, status: string, submitter = "u-sub") =>
    db.prepare(
      `INSERT INTO abstract (id, edition_id, submitter_id, title, status, submitted_at, created_at, updated_at) VALUES ('${id}', 'ed', '${submitter}', 'Title ${id}', '${status}', 1, 1, 1)`,
    );
  const registration = (
    id: string,
    email: string,
    more: { cents?: number; status?: string } = {},
  ) =>
    db.prepare(
      `INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, total_cents, status, created_at, updated_at) VALUES ('${id}', 'ed', 'u-sub', 'rc', 'Student', 'First', '${id}', '${email}', ${more.cents ?? 0}, '${more.status ?? "active"}', 1, 1)`,
    );
  await db.batch([
    ...["u-chair", "u-officer", "u-sub", "u-co", "u-named", "u-r1", "u-r2", "u-r3", "u-r4"].map(
      user,
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed', 'spring-2027', 'Sample Meeting', 'spring', 2027, 'review', 1, 1), ('old', 'spring-2020', 'Old Meeting', 'spring', 2020, 'archived', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES ('rc', 'ed', 'attendance', 'Student', 0, 1)",
    ),
    registration("r1", "a@example.com"),
    registration("r2", "b@example.com", { cents: 2500 }),
    registration("r3", "canceled@example.com", { status: "canceled" }),
    registration("r4", "gone@example.com"),
    db.prepare("UPDATE registration SET account_deleted_at = 1 WHERE id = 'r4'"),
    ...["u-r1", "u-r2", "u-r3"].map((id) =>
      db.prepare(
        `INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g-${id}', '${id}', 'reviewer', 'ed', 'active', 1)`,
      ),
    ),
    abstract("a1", "submitted"),
    abstract("a2", "submitted"),
    abstract("a3", "submitted"),
    abstract("mine", "submitted", "u-chair"),
    abstract("decided", "submitted"),
    abstract("draft", "draft"),
    abstract("gone", "withdrawn"),
    db.prepare(
      "INSERT INTO decision (id, edition_id, abstract_id, outcome, decided_by_id, decided_at, created_at, updated_at) VALUES ('d1', 'ed', 'decided', 'reject', 'u-chair', 1, 1, 1)",
    ),
    // r1 wrote a1, r2 mentors a2, and r3 is at the school of a3's presenter.
    db.prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, is_presenting, created_at) VALUES ('w1', 'a1', 'R', 'One', 'U-R1@example.com', 1, 1, 1), ('w2', 'a1', 'Co', 'Author', 'u-co@example.com', 2, 0, 1), ('w3', 'a3', 'P', 'Three', NULL, 1, 1, 1), ('w4', 'draft', 'Co', 'Author', 'u-co@example.com', 1, 1, 1), ('w5', 'a2', 'u-named', '', NULL, 1, 1, 1)",
    ),
    db.prepare("UPDATE abstract SET mentor_email = 'u-r2@example.com' WHERE id = 'a2'"),
    db.prepare(
      "INSERT INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('f1', 'a3', 1, 'Rice University')",
    ),
    db.prepare(
      "INSERT INTO person (id, display_name, institution, created_at, updated_at) VALUES ('p3', 'Three', 'Rice University', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, verified, created_at) VALUES ('pe3', 'p3', 'u-r3@example.com', 1, 1)",
    ),
    // Someone whose grant was taken away holds an unfinished review of a1.
    db.prepare(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('ra', 'ed', 'a1', 'u-r4', 1, 1)",
    ),
  ]);
});
after(() => mf.dispose());

const reviewersOf = async (abstractId: string) =>
  (
    await db
      .prepare("SELECT reviewer_id AS id FROM review_assignment WHERE abstract_id = ? ORDER BY 1")
      .bind(abstractId)
      .all<{ id: string }>()
  ).results.map((row) => row.id);

test("mail to everyone registered reaches each active person once and records it", async () => {
  const sent: string[] = [];
  const env = {
    BETTER_AUTH_URL: "https://example.org",
    EMAIL_ENABLED: "true",
    EMAIL_FROM: "from@example.org",
    DB: db,
    SEND_EMAIL: {
      send: async (mail: { to: string; subject: string; text: string }) => {
        sent.push(`${mail.to} ${mail.subject}`);
        assert.match(mail.text, /Lot 4\n\nBring your badge/);
        assert.match(mail.text, /https:\/\/example\.org\/meetings\/spring-2027/);
        return { messageId: "m" };
      },
    },
  } as unknown as Env;
  const mail = { subject: "Parking", message: "Lot 4\nBring your badge", to: "all" as const };
  const send = (actor: Actor, more: object = {}) =>
    emailRegistered(env, da, actor, "ed", { ...mail, after: "", ...more });

  const { all, owing } = await registeredAddresses(da, officer, "ed");
  assert.deepEqual(
    all.map(([email]) => email),
    ["a@example.com", "b@example.com"],
  );
  assert.deepEqual(
    owing.map(([email]) => email),
    ["b@example.com"],
  );
  // An officer who runs registrations sends it, though not a chair.
  const first = await send(officer);
  assert.deepEqual([first.batch.sent, first.next], [2, null]);
  assert.deepEqual(sent, ["a@example.com Parking", "b@example.com Parking"]);
  // The same subject again mails nobody; another one goes out the same day.
  assert.equal((await send(chair)).batch.skipped, 2);
  assert.equal((await send(chair, { subject: "Schedule", to: "owing" })).batch.sent, 1);
  assert.equal((await send(chair, { subject: "Rest", after: "a@example.com" })).batch.sent, 1);
  assert.equal(sent.length, 4);
  const before = await da.emailLog.announcements(officer, "ed");
  assert.equal(before.find((m) => m.subject === "Parking")?.sent, 2);

  for (const who of [member("u-sub"), role("u-r1", "reviewer"), role("u-chair", "chair", "old")]) {
    await assert.rejects(send(who), ForbiddenError);
    await assert.rejects(da.emailLog.announcements(who, "ed"), ForbiddenError);
  }
  // The officer's reach into the log stops at announcements.
  await assert.rejects(
    da.emailLog.record(officer, [
      {
        editionId: "ed",
        kind: "decision",
        toEmail: "x@example.com",
        subject: "x",
        outcome: "sent",
      },
    ]),
    ForbiddenError,
  );
});

test("a mailing to more than one batch goes on from where it stopped", async () => {
  await db.batch(
    Array.from({ length: 45 }, (_, i) =>
      db.prepare(
        `INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, total_cents, status, created_at, updated_at) VALUES ('m${i}', 'ed', 'u-sub', 'rc', 'Student', 'M', '${i}', 'm${String(i).padStart(2, "0")}@example.com', 0, 'active', 1, 1)`,
      ),
    ),
  );
  const env = { BETTER_AUTH_URL: "https://example.org" } as unknown as Env;
  const words = { subject: "Long", message: "Hello", to: "all" as const };
  const first = await emailRegistered(env, da, chair, "ed", { ...words, after: "" });
  assert.equal(first.batch.notSent, 40);
  const second = await emailRegistered(env, da, chair, "ed", { ...words, after: first.next! });
  assert.deepEqual([second.batch.notSent, second.next], [7, null]);
});

test("reviewers are assigned automatically around every conflict, and evenly", async () => {
  const auto = (actor: Actor, options: Parameters<typeof da.reviewAssign.auto>[2]) =>
    da.reviewAssign.auto(actor, "ed", options);
  for (const who of [officer, member("u-sub"), role("u-r1", "reviewer")]) {
    await assert.rejects(auto(who, { perAbstract: 2 }), ForbiddenError);
  }
  for (const wrong of [{ perAbstract: 0 }, { perAbstract: 1.5 }, { perAbstract: 2, most: 0 }]) {
    await assert.rejects(auto(chair, wrong), ValidationError);
  }
  // One abstract each at most: every abstract gets its first reviewer, and is still one short.
  assert.deepEqual(await auto(chair, { perAbstract: 2, most: 1 }), {
    assigned: 3,
    short: 3,
    own: 1,
  });
  assert.deepEqual(await auto(chair, { perAbstract: 2 }), { assigned: 3, short: 0, own: 1 });
  assert.deepEqual(await reviewersOf("a1"), ["u-r2", "u-r3", "u-r4"]);
  assert.deepEqual(await reviewersOf("a2"), ["u-r1", "u-r3"]);
  assert.deepEqual(await reviewersOf("a3"), ["u-r1", "u-r2"]);
  for (const id of ["mine", "decided", "draft", "gone"])
    assert.deepEqual(await reviewersOf(id), []);
  const { results } = await db
    .prepare("SELECT id, status FROM abstract WHERE id IN ('a1', 'mine') ORDER BY id")
    .all();
  assert.deepEqual(results, [
    { id: "a1", status: "under_review" },
    { id: "mine", status: "submitted" },
  ]);
  // Allowing the presenter's own school opens the one place left on a3.
  assert.deepEqual(await auto(chair, { perAbstract: 3, sameSchool: true }), {
    assigned: 1,
    short: 2,
    own: 1,
  });
  assert.deepEqual(await reviewersOf("a3"), ["u-r1", "u-r2", "u-r3"]);
});

test("a co-author reads the abstract and its status, and nobody else does", async () => {
  const co = member("u-co");
  assert.deepEqual(
    (await da.abstracts.listCoAuthored(co)).map((a) => [a.id, a.status, a.submitter]),
    [["a1", "under_review", "u-sub"]],
  );
  const read = await da.abstracts.getCoAuthored(co, "a1");
  assert.equal(read.abstract.title, "Title a1");
  assert.deepEqual(
    read.authors.map((a) => a.lastName),
    ["One", "Author"],
  );
  assert.ok(!JSON.stringify(read).includes("@"), "no one's address reaches a co-author");
  // Not a draft, not by a name alone, not the submitter's own, and not a stranger's.
  for (const [who, id] of [
    ["u-co", "draft"],
    ["u-co", "a3"],
    ["u-named", "a2"],
    ["u-sub", "a1"],
  ]) {
    await assert.rejects(da.abstracts.getCoAuthored(member(who), id), NotFoundError);
  }
  // Reading is all: the form, a save, and a withdrawal stay the submitter's.
  await assert.rejects(da.abstracts.getForEdit(co, "a1"), ForbiddenError);
  await assert.rejects(da.abstracts.update(co, "a1", { title: "x" }), ForbiddenError);
  await assert.rejects(da.abstracts.withdraw(co, "a1"), ForbiddenError);
});

test("an organizer enters an abstract for an author, who owns it", async () => {
  const who = { firstName: "Ana", lastName: "Reyes", email: " Ana@Example.com " };
  await assert.rejects(da.abstracts.createFor(member("u-sub"), "ed", who), ForbiddenError);
  await assert.rejects(da.abstracts.createFor(officer, "ed", who), ForbiddenError);
  await assert.rejects(
    da.abstracts.createFor(role("u-chair", "chair", "old"), "old", who),
    ValidationError,
  );
  await assert.rejects(da.abstracts.createFor(chair, "ed", { ...who, email: "no" }), FieldErrors);
  await assert.rejects(
    da.abstracts.createFor(chair, "ed", { ...who, email: "u-chair@example.com" }),
    FieldErrors,
  );

  // Submission is closed (the meeting is in review), and an organizer may still enter one.
  const id = await da.abstracts.createFor(chair, "ed", who);
  const ana = await db
    .prepare("SELECT id FROM user WHERE email = 'ana@example.com'")
    .first<string>("id");
  assert.deepEqual(
    (await da.abstracts.listEntered(chair, "ed")).map((d) => [d.id, d.name, d.email]),
    [[id, "Ana Reyes", "ana@example.com"]],
  );
  await run(
    "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('cat', 'ed', 'General', 1)",
  );
  const form = await da.abstracts.getForEdit(chair, id);
  assert.deepEqual(
    form.authors.map((a) => [a.firstName, a.email, a.isPresenting]),
    [["Ana", "ana@example.com", true]],
  );
  // Held to the same checks as an author's own submission.
  await assert.rejects(da.abstracts.submit(chair, id), FieldErrors);
  await da.abstracts.update(
    chair,
    id,
    {
      title: "Entered",
      bodyText: "Text",
      level: "graduate",
      categoryId: "cat",
      approvalsConfirmed: true,
      // The chair is this student's mentor, which ends their part once it is submitted.
      mentorName: "Chair",
      mentorEmail: "u-chair@example.com",
    },
    {
      affiliations: [{ institution: "Rice University" }],
      authors: [
        {
          firstName: "Ana",
          lastName: "Reyes",
          email: "ana@example.com",
          isPresenting: true,
          isCorresponding: true,
          affiliationOrdinals: [1],
        },
      ],
    },
  );
  assert.equal((await da.abstracts.submit(chair, id)).status, "submitted");
  assert.deepEqual(await da.abstracts.listEntered(chair, "ed"), []);
  await assert.rejects(da.abstracts.getForEdit(chair, id), ForbiddenError);
  assert.deepEqual(
    (await da.abstracts.listMineAll(member(ana!))).map((a) => a.id),
    [id],
  );
});

test("only a draft an organizer started is theirs to finish or delete", async () => {
  await assert.rejects(da.abstracts.submit(chair, "draft"), ForbiddenError);
  await assert.rejects(da.abstracts.deleteOwnDraft(chair, "draft"), ForbiddenError);
  const id = await da.abstracts.createFor(chair, "ed", {
    firstName: "Sub",
    lastName: "Mitter",
    email: "u-sub@example.com",
  });
  await assert.rejects(da.abstracts.deleteOwnDraft(role("u-r1", "reviewer"), id), ForbiddenError);
  await da.abstracts.deleteOwnDraft(chair, id);
  assert.deepEqual(await da.abstracts.listEntered(chair, "ed"), []);
});
