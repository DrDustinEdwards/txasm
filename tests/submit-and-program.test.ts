import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  AlreadyExistsError,
  FieldErrors,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import { openTestData } from "./d1";
import { withdrawingBefore } from "./racing-db";

// What an abstract needs to be submitted (its people), and what a program may hold.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const author: Actor = { userId: "u-sub", grants: [] } as Actor;
const DAY = 86_400_000;
let topic = "";

const people = (override: Record<string, unknown> = {}) => ({
  affiliations: [{ institution: "Rice University", city: "Houston" }],
  authors: [
    {
      firstName: "Ann",
      lastName: "Author",
      email: "ann@example.com",
      isPresenting: true,
      isCorresponding: true,
      affiliationOrdinals: [1],
    },
  ],
  ...override,
});

async function draft(contributors = people(), title = "A study of <em>Vibrio</em>") {
  const created = await da.abstracts.create(author, { editionId: "ed", title: "" });
  await da.abstracts.update(
    author,
    created.id,
    {
      title,
      bodyText: "<p>We studied it.</p>",
      level: "graduate",
      categoryId: topic,
      approvalsConfirmed: true,
    },
    contributors,
  );
  return created.id;
}

before(async () => {
  ({ mf, da } = await openTestData());
  const db = await mf.getD1Database("DB");
  const now = Date.now();
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 1, 1), ('u-sub', 'sub@example.com', 1, 1)",
    ),
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, submission_deadline, meeting_starts_at, meeting_ends_at, created_at, updated_at) VALUES ('ed', 'fall-2027', 'Fall meeting', 'fall', 2027, 'submission_open', ?, ?, ?, 1, 1)",
      )
      .bind(now + 30 * DAY, Date.UTC(2027, 9, 14, 13), Date.UTC(2027, 9, 16, 22)),
  ]);
  topic = (await da.abstractCategories.create(admin, { editionId: "ed", name: "Microbiome" })).id;
});

after(() => mf.dispose());

const refused = (what: RegExp) => (error: unknown) =>
  error instanceof ValidationError && what.test(error.message);

test("a complete abstract submits", async () => {
  const id = await draft();
  const done = await da.abstracts.submit(author, id);
  assert.equal(done.status, "submitted");
  // Only the call that sent it says so: a second click sends nothing, so nothing is announced for it.
  assert.equal(done.sent, true);
  assert.equal((await da.abstracts.submit(author, id)).sent, false);
});

test("submit needs a presenting author, a corresponding author with an email, and an institution for everyone", async () => {
  const one = people().authors[0];
  await assert.rejects(
    da.abstracts.submit(
      author,
      await draft(people({ authors: [{ ...one, isPresenting: false }] })),
    ),
    refused(/who is presenting/),
  );
  await assert.rejects(
    da.abstracts.submit(
      author,
      await draft(people({ authors: [{ ...one, isCorresponding: false }] })),
    ),
    refused(/corresponding author/),
  );
  await assert.rejects(
    da.abstracts.submit(author, await draft(people({ authors: [{ ...one, email: "" }] }))),
    refused(/needs an email/),
  );
  await assert.rejects(
    da.abstracts.submit(
      author,
      await draft(people({ authors: [{ ...one, affiliationOrdinals: [] }] })),
    ),
    refused(/needs an institution/),
  );
  // An institution number that does not exist is dropped on save, so the author is left with none.
  await assert.rejects(
    da.abstracts.submit(
      author,
      await draft(people({ authors: [{ ...one, affiliationOrdinals: [7] }] })),
    ),
    refused(/needs an institution/),
  );
  await assert.rejects(
    da.abstracts.submit(
      author,
      await draft(people({ affiliations: [], authors: [{ ...one, affiliationOrdinals: [] }] })),
    ),
    refused(/institution/),
  );
});

test("an empty abstract is refused with every missing part at once, in the order of the form", async () => {
  const created = await da.abstracts.create(author, { editionId: "ed", title: "" });
  await assert.rejects(
    da.abstracts.submit(author, created.id),
    (error: unknown) =>
      error instanceof FieldErrors &&
      error.fields.map((f) => f.id).join() ===
        "title,bodyText,categoryId,level,approvalsConfirmed,affiliations,authors",
  );
});

test("an author email that is not an address is refused when saved, and the title has a length cap", async () => {
  const one = people().authors[0];
  await assert.rejects(
    draft(people({ authors: [{ ...one, email: "zzz" }] })),
    refused(/valid email/),
  );
  await assert.rejects(
    da.abstracts.submit(author, await draft(people(), "x".repeat(400))),
    refused(/title is too long/),
  );
});

test("an abstract cannot have more than thirty authors", async () => {
  const one = people().authors[0];
  const many = Array.from({ length: 31 }, (_, i) => ({
    ...one,
    lastName: `Author${i}`,
    email: `a${i}@example.com`,
  }));
  await assert.rejects(
    da.abstracts.submit(author, await draft(people({ authors: many }))),
    refused(/up to 30/),
  );
});

test("a session must end after it starts, fall on a meeting day, and not be entered twice", async () => {
  const day = new Date(Date.UTC(2027, 9, 14));
  const session = {
    editionId: "ed",
    title: "Oral session 1",
    sessionDate: day,
    startsAt: new Date(Date.UTC(2027, 9, 14, 14)),
    endsAt: new Date(Date.UTC(2027, 9, 14, 16)),
  };
  await assert.rejects(
    da.programSessions.create(admin, {
      ...session,
      startsAt: session.endsAt,
      endsAt: session.startsAt,
    }),
    refused(/end after it starts/),
  );
  await assert.rejects(
    da.programSessions.create(admin, { ...session, sessionDate: new Date(Date.UTC(2027, 11, 25)) }),
    refused(/outside the meeting/),
  );
  const created = await da.programSessions.create(admin, session);
  await assert.rejects(da.programSessions.create(admin, session), AlreadyExistsError);
  await assert.rejects(
    da.programSessions.update(admin, created.id, { endsAt: new Date(Date.UTC(2027, 9, 14, 13)) }),
    refused(/end after it starts/),
  );
  const saved = await da.programSessions.update(admin, created.id, { location: "Room 2" });
  assert.equal(saved?.location, "Room 2");
});

test("an abstract is added as the kind of presentation it was accepted as, and a speaker once a session", async () => {
  const db = await mf.getD1Database("DB");
  const session = (await da.programSessions.listForEdition(admin, "ed"))[0];
  const poster = await draft();
  await da.abstracts.submit(author, poster);
  await da.decisions.setDecision(admin, {
    abstractId: poster,
    outcome: "accept",
    presentationType: "poster",
  });
  await da.decisions.releaseDecisions(admin, "ed", async () => ({ sent: true }));
  const options = await da.programItems.listUnplacedAbstracts(admin, "ed");
  assert.equal(options.find((o) => o.abstractId === poster)?.format, "poster");
  await assert.rejects(
    da.programItems.addAbstract(admin, { sessionId: session.id, abstractId: poster, kind: "talk" }),
    refused(/accepted as a poster/),
  );
  const added = await da.programItems.addAbstract(admin, {
    sessionId: session.id,
    abstractId: poster,
  });
  assert.equal(added.kind, "poster");
  await assert.rejects(
    da.programItems.update(admin, added.id, { kind: "talk" }),
    refused(/accepted as a poster/),
  );
  await assert.rejects(
    da.programItems.update(admin, added.id, { kind: "break" }),
    refused(/a Talk or a Poster/),
  );
  const noted = await da.programItems.update(admin, added.id, { kind: "poster", note: "Board 4" });
  assert.equal(noted?.note, "Board 4");

  await db
    .prepare(
      "INSERT INTO invited_speaker (id, edition_id, name, created_at, updated_at) VALUES ('sp1', 'ed', 'Dr Keynote', 1, 1)",
    )
    .run();
  await da.programItems.addSpeakerItem(admin, { sessionId: session.id, speakerId: "sp1" });
  await assert.rejects(
    da.programItems.addSpeakerItem(admin, { sessionId: session.id, speakerId: "sp1" }),
    AlreadyExistsError,
  );
});

test("a submit that races a withdrawal does not bring the abstract back", async () => {
  const id = await draft();
  const db = await mf.getD1Database("DB");
  const racing = withdrawingBefore(
    db as unknown as D1Database,
    /^update "abstract" set "status"/i,
    id,
  );
  await racing.abstracts.submit(author, id);
  const row = await db
    .prepare("SELECT status FROM abstract WHERE id = ?")
    .bind(id)
    .first<{ status: string }>();
  assert.equal(row?.status, "withdrawn");
});

test("an author deletes their own draft, and nothing else: not a submitted one, not someone else's", async () => {
  const id = await draft();
  const stranger = { userId: "u-admin", grants: [] } as unknown as Actor;
  // Another account's draft is not theirs to delete, an admin's included.
  await assert.rejects(da.abstracts.deleteOwnDraft(admin, id), ForbiddenError);
  await assert.rejects(da.abstracts.deleteOwnDraft(stranger, id), ForbiddenError);
  await assert.rejects(da.abstracts.deleteOwnDraft(author, "no-such-abstract"), NotFoundError);
  await da.abstracts.deleteOwnDraft(author, id);
  await assert.rejects(da.abstracts.get(author, id), NotFoundError);
  const db = await mf.getD1Database("DB");
  const left = await db
    .prepare("SELECT count(*) AS n FROM author WHERE abstract_id = ?")
    .bind(id)
    .first<{ n: number }>();
  assert.equal(left?.n, 0);

  // A submitted abstract has reached the meeting: it is withdrawn, never deleted.
  const sent = await draft();
  await da.abstracts.submit(author, sent);
  await assert.rejects(da.abstracts.deleteOwnDraft(author, sent), refused(/Only a draft/));
  assert.equal((await da.abstracts.get(author, sent)).status, "submitted");
});

test("an abstract is not submitted until the submitter confirms any IRB, IACUC or IBC approval", async () => {
  const id = await draft();
  await da.abstracts.update(author, id, { approvalsConfirmed: false });
  await assert.rejects(
    da.abstracts.submit(author, id),
    (error: unknown) =>
      error instanceof FieldErrors && error.fields.some((f) => f.id === "approvalsConfirmed"),
  );
  await da.abstracts.update(author, id, { approvalsConfirmed: true });
  assert.equal((await da.abstracts.submit(author, id)).status, "submitted");
});
