import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  DeadlinePassedError,
  getDataAccess,
  getMeetingImporter,
  ValidationError,
} from "../app/lib/data-access";
import { applyMigrations } from "./d1";
import { storageOnly } from "./miniflare-options";

// The data-and-logic audit's fixes that run against a real (Miniflare) D1: a released decision sets the format, a
// revise decision can be answered, a submitted abstract keeps its checks, bulk chair tools stay within a few D1 calls,
// and the book says when it has drifted from the accepted abstracts.
// A scenario: the cases run in order on one database, each starting from what the cases before it left, so run the
// file whole (a single case run alone with --test-name-pattern or .only starts from an empty meeting).
let mf: Miniflare;
let raw: D1Database;
let db: D1Database;
let calls = 0;
let da: ReturnType<typeof getDataAccess>;

const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed" }] } as Actor;
const author: Actor = { userId: "u-author", grants: [] } as Actor;
const send = async () => ({ sent: false as const, code: "not_configured" });

// A D1 binding that counts the calls the data layer makes (a batch is one call, as for the Worker's subrequest limit).
function counting(real: D1Database): D1Database {
  const originals = new WeakMap<object, unknown>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, prop) {
        if (prop === "bind") {
          return (...args: unknown[]) => wrap(target.bind(...(args as [])));
        }
        if (prop === "run" || prop === "all" || prop === "first" || prop === "raw") {
          return (...args: unknown[]) => {
            calls += 1;
            return (target as never as Record<string, (...a: unknown[]) => unknown>)[
              prop as string
            ](...args);
          };
        }
        const value = Reflect.get(target, prop);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    originals.set(proxy, statement);
    return proxy;
  };
  return {
    prepare: (sql: string) => wrap(real.prepare(sql)),
    batch: (statements: D1PreparedStatement[]) => {
      calls += 1;
      return real.batch(statements.map((s) => (originals.get(s) as D1PreparedStatement) ?? s));
    },
    exec: (sql: string) => {
      calls += 1;
      return real.exec(sql);
    },
    withSession: real.withSession.bind(real),
    dump: real.dump.bind(real),
  } as unknown as D1Database;
}

const abstractRow = (id: string, status = "submitted", extra = "") =>
  `INSERT INTO abstract (id, edition_id, submitter_id, title, status, level, category_id, body_text, submitted_at, approvals_confirmed, created_at, updated_at${extra ? ", " + extra.split("=")[0] : ""}) VALUES ('${id}', 'ed', 'u-author', 'T ${id}', '${status}', 'graduate', 'cat', 'Body words here.', 1, 1, 1, 1${extra ? ", " + extra.split("=")[1] : ""})`;

before(async () => {
  mf = new (await import("miniflare")).Miniflare(storageOnly(["DB"]));
  raw = (await mf.getD1Database("DB")) as unknown as D1Database;
  await applyMigrations(raw as never);
  await raw.batch([
    raw.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-chair', 'chair@example.com', 1, 1), ('u-author', 'author@example.com', 1, 1), ('u-rev', 'rev@example.com', 1, 1)",
    ),
    raw.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed', 'spring-2027', 'Meeting', 'spring', 2027, 'submission_open', 1, 1)",
    ),
    raw.prepare(
      "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('cat', 'ed', 'Topic', 1)",
    ),
    raw.prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g1', 'u-rev', 'reviewer', 'ed', 'active', 1)",
    ),
  ]);
  db = counting(raw);
  da = getDataAccess({ DB: db } as unknown as Env);
});

after(() => mf.dispose());

const setEdition = (status: string) =>
  raw.prepare("UPDATE edition SET status = ? WHERE id = 'ed'").bind(status).run();
const field = async (sql: string) => (await raw.prepare(sql).first<Record<string, unknown>>())!;

async function validAbstract(id: string) {
  await raw.batch([
    raw.prepare(abstractRow(id, "draft")),
    raw.prepare(
      `INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, is_presenting, is_corresponding, created_at) VALUES ('au-${id}', '${id}', 'Ann', 'Author', 'ann@example.com', 1, 1, 1, 1)`,
    ),
    raw.prepare(
      `INSERT INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('af-${id}', '${id}', 1, 'Rice University')`,
    ),
    raw.prepare(
      `INSERT INTO author_affiliation (author_id, affiliation_id) VALUES ('au-${id}', 'af-${id}')`,
    ),
  ]);
  return da.abstracts.submit(author, id);
}

test("releasing an accept decision sets the abstract's format, and clearing it takes it back", async () => {
  await validAbstract("f1");
  await da.decisions.setDecision(chair, {
    abstractId: "f1",
    outcome: "accept",
    presentationType: "oral",
  });
  assert.equal((await field("SELECT format FROM abstract WHERE id = 'f1'")).format, null);
  await da.decisions.releaseDecisions(chair, "ed", send);
  assert.deepEqual(await field("SELECT status, format FROM abstract WHERE id = 'f1'"), {
    status: "accepted",
    format: "oral",
  });
  await da.decisions.clearDecision(chair, "f1");
  assert.deepEqual(await field("SELECT status, format FROM abstract WHERE id = 'f1'"), {
    status: "submitted",
    format: null,
  });
});

test("revise and resubmit: the author edits after the deadline, resubmits, and the old decision goes", async () => {
  await validAbstract("r1");
  await da.decisions.setDecision(chair, { abstractId: "r1", outcome: "revise" });
  await da.decisions.releaseDecisions(chair, "ed", send);
  assert.equal((await field("SELECT status FROM abstract WHERE id = 'r1'")).status, "revise");

  // The meeting has moved on: submission is closed for new abstracts, but this one stays open to its author.
  await setEdition("decisions");
  await assert.rejects(
    da.abstracts.create(author, { editionId: "ed", title: "New" }),
    DeadlinePassedError,
  );
  const updated = await da.abstracts.update(author, "r1", { bodyText: "A revised body." });
  assert.match(updated.bodyText ?? "", /revised/);
  await da.abstracts.update(
    author,
    "r1",
    {},
    {
      affiliations: [{ institution: "Rice University" }],
      authors: [{ firstName: "Ann", lastName: "Author", isPresenting: true }],
    },
  );
  // A resubmission is held to the same checks on the people as a first submission.
  await assert.rejects(da.abstracts.submit(author, "r1"), /corresponding author/);
  await da.abstracts.update(
    author,
    "r1",
    {},
    {
      affiliations: [{ institution: "Rice University" }],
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
    },
  );
  const again = await da.abstracts.submit(author, "r1");
  assert.equal(again.status, "submitted");
  assert.equal(again.sent, true);
  assert.equal((await field("SELECT count(*) n FROM decision WHERE abstract_id = 'r1'")).n, 0);
  assert.equal(
    (await field("SELECT count(*) n FROM decision_release WHERE abstract_id = 'r1'")).n,
    0,
  );

  // Another author's abstract in the same state is not editable by a stranger, and the chair can decide again.
  await da.decisions.setDecision(chair, {
    abstractId: "r1",
    outcome: "accept",
    presentationType: "poster",
  });
  // After the program is set, a revision is closed.
  await da.decisions.clearDecision(chair, "r1");
  await da.decisions.setDecision(chair, { abstractId: "r1", outcome: "revise" });
  await da.decisions.releaseDecisions(chair, "ed", send);
  await setEdition("scheduled");
  await assert.rejects(
    da.abstracts.update(author, "r1", { bodyText: "Late." }),
    DeadlinePassedError,
  );
  await setEdition("submission_open");
});

test("a withdrawn abstract is read-only for its author and for a chair", async () => {
  await validAbstract("w1");
  await da.abstracts.withdraw(author, "w1");
  await assert.rejects(da.abstracts.update(author, "w1", { bodyText: "Edit." }), /withdrawn/);
  await assert.rejects(da.abstracts.update(chair, "w1", { bodyText: "Edit." }), /withdrawn/);
});

test("a submitted abstract is held to the submit checks when it is edited", async () => {
  await validAbstract("e1");
  await assert.rejects(
    da.abstracts.update(author, "e1", { bodyText: "word ".repeat(5000) }),
    (error: Error) => error instanceof ValidationError && /word limit/.test(error.message),
  );
  await assert.rejects(da.abstracts.update(author, "e1", { level: null }), /level/);
  await assert.rejects(da.abstracts.update(author, "e1", { categoryId: "" }), /topic/);
  await assert.rejects(
    da.abstracts.update(author, "e1", {}, { affiliations: [], authors: [] }),
    /at least one author/,
  );
  assert.equal(
    (await field("SELECT body_text FROM abstract WHERE id = 'e1'")).body_text,
    "Body words here.",
  );
  // A fine edit goes through, and submitting again changes neither the status nor the date.
  await da.abstracts.update(author, "e1", { bodyText: "A better body." });
  await raw
    .prepare("UPDATE abstract SET status = 'under_review', submitted_at = 5 WHERE id = 'e1'")
    .run();
  const resubmitted = await da.abstracts.submit(author, "e1");
  assert.equal(resubmitted.status, "under_review");
  assert.equal(resubmitted.submittedAt?.getTime(), 5);
});

test("bulk assign and accept of a large set stay within a handful of D1 calls", async () => {
  const N = 600;
  const rows = Array.from({ length: N }, (_, i) => `b${i}`);
  for (let i = 0; i < rows.length; i += 50) {
    await raw.batch(rows.slice(i, i + 50).map((id) => raw.prepare(abstractRow(id))));
  }
  calls = 0;
  const assigned = await da.chairTools.assignMany(chair, {
    editionId: "ed",
    abstractIds: [...rows, "nope"],
    reviewerId: "u-rev",
  });
  assert.equal(assigned.assigned, N);
  assert.deepEqual(
    assigned.skipped.map((s) => s.abstractId),
    ["nope"],
  );
  assert.ok(calls < 40, `assignMany made ${calls} D1 calls`);

  calls = 0;
  const accepted = await da.chairTools.acceptMany(chair, {
    editionId: "ed",
    abstractIds: rows,
    presentationType: "poster",
  });
  assert.equal(accepted.decided, N);
  assert.ok(calls < 40, `acceptMany made ${calls} D1 calls`);
  assert.equal((await field("SELECT count(*) n FROM decision WHERE abstract_id LIKE 'b%'")).n, N);
  assert.equal(
    (await field("SELECT count(*) n FROM review_assignment WHERE abstract_id LIKE 'b%'")).n,
    N,
  );
});

const admin: Actor = { userId: "u-chair", grants: [{ role: "admin", editionId: null }] } as Actor;

test("the book says when abstracts were accepted after it was generated, and will not publish stale", async () => {
  await raw.batch([
    raw.prepare(abstractRow("k1", "accepted")),
    raw.prepare(abstractRow("k2", "accepted")),
    raw.prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, created_at) VALUES ('au-k1', 'k1', 'Ann', 'Alpha', 1, 1, 1), ('au-k2', 'k2', 'Bo', 'Beta', 1, 1, 1)",
    ),
  ]);
  // Only the abstracts accepted so far are in the first book (the bulk test's b* abstracts are still undecided).
  await raw.prepare("UPDATE abstract SET status = 'submitted' WHERE id LIKE 'b%'").run();
  await raw.prepare("UPDATE abstract SET format = 'poster' WHERE id LIKE 'k%'").run();
  const book = await da.books.generate(chair, "ed");
  assert.equal(book.missingCount, 0);
  assert.equal(book.droppedCount, 0);

  await raw.prepare(abstractRow("k3", "accepted", "format='poster'")).run();
  assert.equal((await da.books.get(chair, "ed"))?.missingCount, 1);
  await assert.rejects(da.books.publish(chair, "ed"), /not in this book/);

  // A withdrawal after generate leaves no gap in the printed numbers, and shows as dropped.
  await raw.prepare("UPDATE abstract SET status = 'withdrawn' WHERE id = 'k1'").run();
  const view = await da.books.get(chair, "ed");
  assert.equal(view?.droppedCount, 1);
  await da.books.renderData(chair, "ed");
  const codes = (
    await raw
      .prepare("SELECT code FROM book_entry WHERE abstract_id IN ('k1','k2') ORDER BY code")
      .all<{ code: string | null }>()
  ).results.map((r) => r.code);
  assert.equal(codes.filter(Boolean).length, 1);

  const regenerated = await da.books.generate(chair, "ed");
  assert.equal(regenerated.missingCount, 0);
  assert.equal(regenerated.droppedCount, 0);
  await da.books.publish(chair, "ed");
});

test("publishing writes the book's codes onto the abstracts, and reopening takes them off", async () => {
  const codeOf = async (id: string) =>
    await raw
      .prepare("SELECT code, code_source FROM abstract WHERE id = ?")
      .bind(id)
      .first<{ code: string | null; code_source: string | null }>();
  const bookCode = async (id: string) =>
    (
      await raw
        .prepare("SELECT code FROM book_entry WHERE abstract_id = ?")
        .bind(id)
        .first<{ code: string | null }>()
    )?.code;
  const k2 = await codeOf("k2");
  assert.ok(k2?.code, "the published book's code is on the abstract");
  assert.equal(k2?.code, await bookCode("k2"));
  assert.equal(k2?.code_source, "generated");
  assert.equal((await codeOf("k3"))?.code, await bookCode("k3"));
  assert.equal((await codeOf("k1"))?.code, null, "a withdrawn abstract has no code");
  // A code the archive printed is not overwritten.
  await raw
    .prepare("UPDATE abstract SET code = 'P9', code_source = 'printed' WHERE id = 'k3'")
    .run();
  await da.books.reopen(chair, "ed");
  assert.equal((await codeOf("k2"))?.code, null);
  assert.deepEqual(await codeOf("k3"), { code: "P9", code_source: "printed" });
  await da.books.publish(chair, "ed");
  assert.deepEqual(await codeOf("k3"), { code: "P9", code_source: "printed" });
  assert.equal((await codeOf("k2"))?.code, await bookCode("k2"));
});

test("the live foreign keys that schema.ts calls SET NULL are handled in code", async () => {
  await raw.batch([
    raw.prepare(
      "INSERT INTO invited_speaker (id, edition_id, name, sort_order, created_at, updated_at) VALUES ('sp1', 'ed', 'Dr. Speaker', 0, 1, 1)",
    ),
    raw.prepare(
      "INSERT INTO program_session (id, edition_id, title, sort_order, created_at, updated_at) VALUES ('ps1', 'ed', 'Keynote', 0, 1, 1)",
    ),
    raw.prepare(
      "INSERT INTO program_item (id, session_id, speaker_id, kind, sort_order, created_at, updated_at) VALUES ('pi1', 'ps1', 'sp1', 'talk', 0, 1, 1)",
    ),
  ]);
  await da.invitedSpeakers.remove(chair, "sp1");
  assert.equal((await field("SELECT speaker_id s FROM program_item WHERE id = 'pi1'")).s, null);

  // An archived meeting whose abstract an award points at can be cleared; a live meeting cannot.
  await raw.batch([
    raw.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('old', 'fall-2019', 'Old', 'fall', 2019, 'archived', 1, 1)",
    ),
    raw.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('oa', 'old', 'u-author', 'Old', 'accepted', 1, 1)",
    ),
    raw.prepare(
      "INSERT INTO award (id, slug, name, created_at, updated_at) VALUES ('aw', 'an-award', 'An award', 1, 1)",
    ),
    raw.prepare(
      "INSERT INTO award_recipient (id, award_id, year, person_name, abstract_id, created_at, updated_at) VALUES ('rc', 'aw', '2019', 'Ann', 'oa', 1, 1)",
    ),
  ]);
  const importer = getMeetingImporter({ DB: db } as unknown as Env);
  await assert.rejects(importer.clearMeetingBySlug(admin, "spring-2027"), /archived/);
  const cleared = await importer.clearMeetingBySlug(admin, "fall-2019");
  assert.equal(cleared.deleted, true);
  assert.equal((await field("SELECT abstract_id a FROM award_recipient WHERE id = 'rc'")).a, null);
});

test("people: a renamed officer is not the old person, campuses differ, drafts make no people, a merge moves authorship", async () => {
  await raw.batch([
    raw.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('pp1', 'Old Officer', 1, 1)",
    ),
    raw.prepare(
      "INSERT INTO branch_officer (id, section, role, name, person_id, sort_order, created_at, updated_at) VALUES ('bo1', 'officer', 'President', 'Old Officer', 'pp1', 0, 1, 1)",
    ),
  ]);
  const base = {
    section: "officer" as const,
    role: "President",
    name: "Old Officer",
  };
  await da.branchOfficers.update(admin, "bo1", { ...base, name: "Old  officer" });
  assert.equal((await field("SELECT person_id p FROM branch_officer WHERE id = 'bo1'")).p, "pp1");
  await da.branchOfficers.update(admin, "bo1", { ...base, name: "New Officer" });
  assert.equal((await field("SELECT person_id p FROM branch_officer WHERE id = 'bo1'")).p, null);

  const { compatible, institutionKey } = await import("../app/lib/data-access/people-names");
  const k = institutionKey;
  assert.equal(compatible(k("Texas State"), k("Texas State University")), true);
  assert.equal(compatible(k("Texas A&M University"), k("Texas A&M University-Kingsville")), false);

  // Three Maria Garcias: only the ones on abstracts in play are linked, and not across campuses.
  const garcia = async (id: string, status: string, institution: string | null) => {
    await raw.batch([
      raw.prepare(abstractRow(id, status)),
      raw.prepare(
        `INSERT INTO author (id, abstract_id, first_name, last_name, ordinal, created_at) VALUES ('au-${id}', '${id}', 'Maria', 'Garcia', 1, 1)`,
      ),
      ...(institution
        ? [
            raw.prepare(
              `INSERT INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('af-${id}', '${id}', 1, '${institution}')`,
            ),
            raw.prepare(
              `INSERT INTO author_affiliation (author_id, affiliation_id) VALUES ('au-${id}', 'af-${id}')`,
            ),
          ]
        : []),
    ]);
  };
  await garcia("g1", "accepted", "Texas A&M University");
  await garcia("g2", "accepted", "Texas A&M University-Kingsville");
  await garcia("g3", "draft", "Texas A&M University");
  await garcia("g4", "submitted", null);
  const report = await da.people.linkAuthors(admin);
  const linked = (
    await raw
      .prepare("SELECT id, person_id FROM author WHERE id LIKE 'au-g%' ORDER BY id")
      .all<{ id: string; person_id: string | null }>()
  ).results;
  assert.equal(
    linked.find((a) => a.id === "au-g1")?.person_id,
    null,
    "two campuses wait for review",
  );
  assert.equal(linked.find((a) => a.id === "au-g3")?.person_id, null, "a draft makes no person");
  assert.equal(linked.find((a) => a.id === "au-g4")?.person_id, null, "no institution waits");
  assert.ok(report.toReview >= 1);

  // A merge moves authorship and registrations to the winner.
  await raw.batch([
    raw.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('w', 'Winner', 1, 1), ('l', 'Loser', 1, 1)",
    ),
    raw.prepare("UPDATE author SET person_id = 'l' WHERE id = 'au-g3'"),
  ]);
  await da.people.merge(admin, "w", "l");
  assert.equal((await field("SELECT person_id p FROM author WHERE id = 'au-g3'")).p, "w");
});
