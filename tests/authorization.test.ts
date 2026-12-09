import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { Miniflare } from "miniflare";
import {
  AlreadyExistsError,
  ConflictOfInterestError,
  ForbiddenError,
  ValidationError,
  authorMayEdit,
  getActor,
  getDataAccess,
  isAdmin,
  type Actor,
} from "../app/lib/data-access";
import { ACCOUNT_REFERENCES } from "../app/lib/data-access/account";
import { getTableName } from "drizzle-orm";
import { applyMigrations } from "./d1";

// The data-access layer is the security boundary and
// every listing is a per-edition query, so both are tested against
// real D1 with the real migrations. Meeting A has more accepted abstracts than
// D1 binds in one query (100), as real meetings do (spring 2026 had 108), and
// meeting B has its own, which must never show up in A's lists.
let mf: Miniflare;
let d1: D1Database;
let dataAccess: ReturnType<typeof getDataAccess>;

const IN_A = 120;
const IN_B = 3;
const chairOfA: Actor = {
  userId: "u-chair",
  grants: [{ role: "chair", editionId: "ed-a" }],
} as Actor;
const author: Actor = { userId: "u-author", grants: [] } as Actor;
const stranger: Actor = { userId: "u-stranger", grants: [] } as Actor;

before(async () => {
  mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok') } }",
    d1Databases: ["DB"],
  });
  const db = await mf.getD1Database("DB");
  d1 = db as unknown as D1Database;
  await applyMigrations(db);
  const run = (sql: string, ...values: unknown[]) =>
    db
      .prepare(sql)
      .bind(...values)
      .run();
  for (const id of ["u-chair", "u-author", "u-stranger"]) {
    await run(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES (?, ?, 1, 1)",
      id,
      `${id}@example.com`,
    );
  }
  for (const [id, slug, season] of [
    ["ed-a", "spring-2026", "spring"],
    ["ed-b", "fall-2026", "fall"],
  ]) {
    await run(
      "INSERT INTO edition (id, slug, name, season, year, status, abstracts_public_at, created_at, updated_at) VALUES (?, ?, 'Sample meeting', ?, 2026, 'scheduled', 1, 1, 1)",
      id,
      slug,
      season,
    );
  }
  const abstracts: Array<[string, string]> = [
    ...Array.from({ length: IN_A }, (_, i) => [`a-${i}`, "ed-a"] as [string, string]),
    ...Array.from({ length: IN_B }, (_, i) => [`b-${i}`, "ed-b"] as [string, string]),
  ];
  const statements = abstracts.flatMap(([id, editionId]) => [
    db
      .prepare(
        "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES (?, ?, 'u-author', ?, 'accepted', 1, 1)",
      )
      .bind(id, editionId, `Sample abstract ${id}`),
    db
      .prepare(
        "INSERT INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, created_at) VALUES (?, ?, 'Sam', ?, 1, 1, 1)",
      )
      .bind(`au-${id}`, id, `Author ${id}`),
    db
      .prepare(
        "INSERT INTO affiliation (id, abstract_id, ordinal, institution) VALUES (?, ?, 1, 'Sample University')",
      )
      .bind(`af-${id}`, id),
    db
      .prepare("INSERT INTO author_affiliation (author_id, affiliation_id) VALUES (?, ?)")
      .bind(`au-${id}`, `af-${id}`),
  ]);
  await db.batch(statements);
  dataAccess = getDataAccess({ DB: db } as unknown as Env);
});

after(async () => {
  await mf.dispose();
});

test("a chair of one meeting cannot add a sponsor to another", async () => {
  await assert.rejects(
    dataAccess.sponsors.create(chairOfA, { editionId: "ed-b", name: "Sample Lab" }),
    ForbiddenError,
  );
});

test("a sponsor link must be http or https", async () => {
  await assert.rejects(
    dataAccess.sponsors.create(chairOfA, {
      editionId: "ed-a",
      name: "Sample Lab",
      url: "javascript:alert(1)",
    }),
    ValidationError,
  );
  const sponsor = await dataAccess.sponsors.create(chairOfA, {
    editionId: "ed-a",
    name: "Sample Lab",
    url: "https://example.com",
  });
  await assert.rejects(
    dataAccess.sponsors.update(chairOfA, sponsor.id, { url: " data:text/html,x" }),
    ValidationError,
  );
});

test("an abstract is read only by its submitter, its chair or an assigned reviewer", async () => {
  assert.equal((await dataAccess.abstracts.get(author, "a-0")).id, "a-0");
  assert.equal((await dataAccess.abstracts.get(chairOfA, "a-0")).id, "a-0");
  await assert.rejects(dataAccess.abstracts.get(stranger, "a-0"), ForbiddenError);
  await assert.rejects(dataAccess.abstracts.get(chairOfA, "b-0"), ForbiddenError);
});

test("an author cannot be assigned to review their own abstract", async () => {
  await assert.rejects(
    dataAccess.reviews.assignReviewer(chairOfA, { abstractId: "a-0", reviewerId: "u-author" }),
    ConflictOfInterestError,
  );
});

test("a meeting's lists hold all of its abstracts and none of another's", async () => {
  const onlyA = (ids: string[]) => {
    assert.equal(ids.length, IN_A);
    assert.ok(ids.every((id) => id.startsWith("a-")));
  };
  onlyA((await dataAccess.abstracts.listForEdition(chairOfA, "ed-a")).map((r) => r.id));
  onlyA((await dataAccess.decisions.listForEdition(chairOfA, "ed-a")).map((r) => r.id));
  onlyA(
    (await dataAccess.programItems.listUnplacedAbstracts(chairOfA, "ed-a")).map(
      (r) => r.abstractId,
    ),
  );
  const book = await dataAccess.books.generate(chairOfA, "ed-a");
  onlyA(book.sections.flatMap((s) => s.entries.map((e) => e.abstractId)));
  assert.equal((await dataAccess.books.renderData(chairOfA, "ed-a")).entryCount, IN_A);
  const listing = await dataAccess.publicAbstracts.listForEdition("spring-2026");
  assert.equal(listing?.abstracts.length, IN_A);
  assert.deepEqual(listing?.abstracts[0].authors[0].affiliationOrdinals, [1]);
  await assert.rejects(dataAccess.abstracts.listForEdition(chairOfA, "ed-b"), ForbiddenError);
});

test("a public abstract is found by its own id, so a withdrawal never moves a link to another paper", async () => {
  const listing = await dataAccess.publicAbstracts.listForEdition("spring-2026");
  const [first, second] = listing!.abstracts;
  const before = await dataAccess.publicAbstracts.getOne("spring-2026", second.id);
  assert.equal(before?.abstract.id, second.id);
  await d1.prepare("UPDATE abstract SET status = 'withdrawn' WHERE id = ?").bind(first.id).run();
  try {
    const after = await dataAccess.publicAbstracts.getOne("spring-2026", second.id);
    assert.equal(after?.abstract.title, before?.abstract.title);
    assert.equal(await dataAccess.publicAbstracts.getOne("spring-2026", first.id), null);
    assert.equal(await dataAccess.publicAbstracts.getOne("spring-2026", "1"), null);
  } finally {
    await d1.prepare("UPDATE abstract SET status = 'accepted' WHERE id = ?").bind(first.id).run();
  }
});

test("an author's decisions come back in one read, theirs only", async () => {
  await d1
    .prepare(
      "INSERT INTO decision (id, edition_id, abstract_id, outcome, presentation_type, decided_by_id, decided_at, created_at, updated_at) VALUES ('d-a-1', 'ed-a', 'a-1', 'accept', 'poster', 'u-chair', 1, 1, 1)",
    )
    .run();
  try {
    assert.equal((await dataAccess.decisions.listForMine(author)).size, 0, "staged stays hidden");
    await d1
      .prepare(
        "INSERT INTO decision_release (abstract_id, edition_id, released_by_id, released_at) VALUES ('a-1', 'ed-a', 'u-chair', 1)",
      )
      .run();
    const mine = await dataAccess.decisions.listForMine(author);
    assert.deepEqual([...mine.keys()], ["a-1"]);
    assert.equal(mine.get("a-1")?.outcome, "accept");
    assert.deepEqual(
      await dataAccess.decisions.getForAbstract(author, "a-1"),
      mine.get("a-1"),
      "the same fields getForAbstract gives",
    );
    assert.equal((await dataAccess.decisions.listForMine(stranger)).size, 0);
  } finally {
    await d1.batch([
      d1.prepare("DELETE FROM decision_release WHERE abstract_id = 'a-1'"),
      d1.prepare("DELETE FROM decision WHERE id = 'd-a-1'"),
    ]);
  }
});

// Saving an abstract's authors replaces them, its affiliations and their links together: one bad field refuses the
// save before anything is deleted, so the abstract keeps the lists it had.
test("an abstract's authors and affiliations are replaced together or not at all", async () => {
  const chairOfB = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-b" }] } as Actor;
  const lines = () =>
    d1
      .prepare(
        "SELECT au.last_name AS name, af.institution AS institution FROM author au LEFT JOIN author_affiliation l ON l.author_id = au.id LEFT JOIN affiliation af ON af.id = l.affiliation_id WHERE au.abstract_id = 'b-0' ORDER BY au.ordinal, af.ordinal",
      )
      .all()
      .then((r) => r.results);
  const before = await lines();
  assert.deepEqual(before, [{ name: "Author b-0", institution: "Sample University" }]);

  await assert.rejects(
    dataAccess.abstracts.setContributors(chairOfB, "b-0", {
      affiliations: [{ institution: "Example College" }],
      authors: [{ firstName: "Ada", lastName: 42 as unknown as string, affiliationOrdinals: [1] }],
    }),
    ValidationError,
  );
  assert.deepEqual(await lines(), before);

  await dataAccess.abstracts.setContributors(chairOfB, "b-0", {
    affiliations: [{ institution: "Example College" }, { institution: "Sample University" }],
    authors: [
      { firstName: "Ada", lastName: "Lovelace", affiliationOrdinals: [2, 1, 1] },
      {
        firstName: "Sam",
        lastName: "Sample",
        email: "U-Stranger@example.com",
        affiliationOrdinals: [2, 9],
      },
    ],
  });
  const linked = await d1
    .prepare("SELECT last_name, user_id FROM author WHERE abstract_id = 'b-0' ORDER BY ordinal")
    .all()
    .then((r) => r.results);
  assert.deepEqual(linked, [
    { last_name: "Lovelace", user_id: null },
    { last_name: "Sample", user_id: "u-stranger" },
  ]);
  assert.deepEqual(await lines(), [
    { name: "Lovelace", institution: "Example College" },
    { name: "Lovelace", institution: "Sample University" },
    { name: "Sample", institution: "Sample University" },
  ]);
});

// Deleting an account (/account): the person goes, what they put into a Meeting stays, handed to a
// "Deleted account" user. The list must name every reference to user.id that does not cascade, or the
// delete would fail on a foreign key after Better Auth had already ended the sessions.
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
  await dataAccess.account.handOverRecords("u-author");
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

test("deleting an account clears health-adjacent and third-party details, and the address, but keeps the attendance record", async () => {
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
  assert.deepEqual(await personal("r-gone"), cleared);
  assert.deepEqual(await personal("r-own"), cleared);
  assert.equal((await personal("r-keep"))?.dietary, "vegan");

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
  assert.deepEqual(done, { registrations: 1, messages: 1, mail: 0, editions: ["ed-old"] });
  const old = await d1
    .prepare(
      "SELECT dietary, access_needs, emergency_contact, first_name FROM registration WHERE id = 'pr-old'",
    )
    .first();
  assert.deepEqual(old, {
    dietary: null,
    access_needs: null,
    emergency_contact: null,
    first_name: "Zed",
  });
  const recent = await d1
    .prepare("SELECT dietary FROM registration WHERE id = 'pr-recent'")
    .first<{ dietary: string }>();
  assert.equal(recent?.dietary, "vegan");
  const kept = await d1.prepare("SELECT id FROM contact_message").all<{ id: string }>();
  assert.deepEqual(kept.results, [{ id: "cm-new" }]);
});

test("an author edits an abstract only while it is a draft or submitted; a chair always may", async () => {
  await d1
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-dec', 'fall-2028', 'Open meeting', 'fall', 2028, 'submission_open', 1, 1)",
    )
    .run();
  await d1
    .prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-dec', 'dec@example.com', 1, 1)",
    )
    .run();
  const submitter = { userId: "u-dec", grants: [] } as unknown as Actor;
  const chair = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-dec" }] } as Actor;
  const { id } = await dataAccess.abstracts.create(submitter, {
    editionId: "ed-dec",
    title: "Sample",
  });
  // A submitted abstract is held to the submit checks when its author edits it, so this one passes them.
  await d1.batch([
    d1.prepare(
      "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('cat-dec', 'ed-dec', 'Topic', 1)",
    ),
    d1
      .prepare(
        "UPDATE abstract SET body_text = 'A body.', level = 'graduate', category_id = 'cat-dec' WHERE id = ?",
      )
      .bind(id),
    d1
      .prepare(
        "INSERT INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, created_at) VALUES ('au-dec', ?, 'Ann', 'Author', 1, 1, 1)",
      )
      .bind(id),
  ]);
  const setStatus = (status: string) =>
    d1.prepare("UPDATE abstract SET status = ? WHERE id = ?").bind(status, id).run();

  for (const status of ["draft", "submitted", "revise"]) {
    await setStatus(status);
    await dataAccess.abstracts.update(submitter, id, { title: `Edit ${status}` });
  }
  for (const status of ["under_review", "accepted", "rejected", "withdrawn"]) {
    await setStatus(status);
    await assert.rejects(
      dataAccess.abstracts.update(submitter, id, { title: "Late change" }),
      ValidationError,
      status,
    );
    await assert.rejects(
      dataAccess.abstracts.setContributors(submitter, id, {
        authors: [],
        affiliations: [],
      } as never),
      ValidationError,
      status,
    );
    // A withdrawn abstract is read-only for everyone; any other status a chair may still edit.
    if (status === "withdrawn") {
      await assert.rejects(
        dataAccess.abstracts.update(chair, id, { title: "Chair change" }),
        ValidationError,
      );
    } else {
      await dataAccess.abstracts.update(chair, id, { title: `Chair ${status}` });
    }
  }
  // The page and the data layer agree: an author may change a draft or submitted abstract while submission is open, and
  // one sent back for revision until the program is set; accepted, rejected and withdrawn stay read-only.
  const open = {
    status: "submission_open",
    submissionOpensAt: null,
    submissionDeadline: null,
  } as const;
  const afterDeadline = { ...open, submissionDeadline: new Date(Date.now() - 61_000) };
  const scheduled = { ...open, status: "scheduled" } as const;
  assert.equal(authorMayEdit(open, "draft"), true);
  assert.equal(authorMayEdit(open, "submitted"), true);
  assert.equal(authorMayEdit(open, "revise"), true);
  for (const status of ["accepted", "rejected", "withdrawn", "under_review"] as const) {
    assert.equal(authorMayEdit(open, status), false, status);
  }
  assert.equal(authorMayEdit(afterDeadline, "submitted"), false);
  assert.equal(authorMayEdit(afterDeadline, "revise"), true);
  assert.equal(authorMayEdit(scheduled, "revise"), false);
});

test("only an account with a submitted abstract adds to the institution list", async () => {
  const stranger = { userId: "u-stranger", grants: [] } as Actor;
  const input = { name: "Spam University", city: "Nowhere" };
  await assert.rejects(dataAccess.institutions.ensure(stranger, input), ForbiddenError);
  await d1
    .prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('a-draft-only', 'ed-a', 'u-stranger', 'Draft', 'draft', 1, 1)",
    )
    .run();
  await assert.rejects(dataAccess.institutions.ensure(stranger, input), ForbiddenError);
  await d1.prepare("UPDATE abstract SET status = 'submitted' WHERE id = 'a-draft-only'").run();
  assert.equal((await dataAccess.institutions.ensure(stranger, input)).name, "Spam University");
  await d1.prepare("DELETE FROM abstract WHERE id = 'a-draft-only'").run();
});

test("an institution's name and place are capped", async () => {
  // A chair adds without an abstract of their own.
  const ok = await dataAccess.institutions.ensure(chairOfA, {
    name: "Cap University",
    city: "Waco",
  });
  assert.equal(ok.name, "Cap University");
  for (const input of [
    { name: "x".repeat(201) },
    { name: "Fine", city: "c".repeat(101) },
    { name: "Fine", region: "r".repeat(101) },
    { name: "Fine", country: "u".repeat(101) },
  ]) {
    await assert.rejects(dataAccess.institutions.ensure(chairOfA, input), ValidationError);
  }
  await dataAccess.institutions.ensure(chairOfA, { name: "n".repeat(200), city: "c".repeat(100) });
});

test("platform admin is the ADMIN_EMAIL and CO_OWNER_EMAILS roster on every request, never an old admin grant", async () => {
  await d1
    .prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-former', 'former@example.com', 1, 1)",
    )
    .run();
  // An admin row seeded at sign-up before admin moved to the list.
  await d1
    .prepare(
      "INSERT INTO role_grant (id, user_id, role, edition_id, status, created_at) VALUES ('g-former', 'u-former', 'admin', NULL, 'active', 1)",
    )
    .run();
  const user = { id: "u-former", email: "Former@example.com" };
  const env = (admin: string, coOwners = "") =>
    ({ DB: d1, ADMIN_EMAIL: admin, CO_OWNER_EMAILS: coOwners }) as unknown as Env;
  assert.equal(isAdmin(await getActor(env("someone@example.com"), user)), false);
  assert.equal(
    isAdmin(await getActor(env("someone@example.com", "x@example.com, former@example.com"), user)),
    true,
  );
  assert.equal(isAdmin(await getActor(env("", "former@example.com"), user)), false);
});

test("award search matches %, _ and backslash as typed, in the term and the institution filter", async () => {
  const run = (sql: string, ...values: unknown[]) =>
    d1
      .prepare(sql)
      .bind(...values)
      .run();
  await run(
    "INSERT INTO award (id, slug, name, created_at, updated_at) VALUES ('aw-1', 'sample-award', 'Sample Award', 1, 1)",
  );
  for (const [id, person, institution] of [
    ["ar-1", "Pat 50% Sample", "Sample_Lab"],
    ["ar-2", "Pat 500 Sample", "SampleXLab"],
  ]) {
    await run(
      "INSERT INTO award_recipient (id, award_id, year, person_name, institution, created_at, updated_at) VALUES (?, 'aw-1', '2026', ?, ?, 1, 1)",
      id,
      person,
      institution,
    );
  }
  const ids = async (query: string, institution?: string) =>
    (await dataAccess.awardRecipients.search(query, { institution })).map((r) => r.id).sort();
  assert.deepEqual(await ids("50%"), ["ar-1"]);
  assert.deepEqual(await ids("", "Sample_Lab"), ["ar-1"]);
  assert.deepEqual(await ids("50"), ["ar-1", "ar-2"]);
});

test("a very long search term returns no results instead of failing the query", async () => {
  for (const char of ["x", "%", "é", "細"]) {
    const long = char.repeat(200);
    assert.deepEqual((await dataAccess.publicAbstracts.search(long)).results, []);
    assert.deepEqual(await dataAccess.awardRecipients.search(long), []);
  }
});

// Two chairs adding the same abstract at once: the check alone lets both through, the unique index on
// program_item.abstract_id lets exactly one row land.
test("an abstract can be placed in the program only once, even when added concurrently", async () => {
  await d1
    .prepare(
      "INSERT INTO program_session (id, edition_id, title, sort_order, created_at, updated_at) VALUES ('s-1', 'ed-a', 'Sample session', 0, 1, 1), ('s-2', 'ed-a', 'Other session', 1, 1, 1)",
    )
    .run();
  const results = await Promise.allSettled([
    dataAccess.programItems.addAbstract(chairOfA, { sessionId: "s-1", abstractId: "a-1" }),
    dataAccess.programItems.addAbstract(chairOfA, { sessionId: "s-2", abstractId: "a-1" }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const lost = results.find((r) => r.status === "rejected");
  assert.ok(lost && lost.status === "rejected" && lost.reason instanceof AlreadyExistsError);
  const rows = await d1
    .prepare("SELECT COUNT(*) AS n FROM program_item WHERE abstract_id = 'a-1'")
    .first<{ n: number }>();
  assert.equal(rows?.n, 1);
});

test("a submitter starts and edits an abstract only while the meeting's submission is open", async () => {
  const set = (status: string) =>
    d1.prepare("UPDATE edition SET status = ? WHERE id = 'ed-sub'").bind(status).run();
  await d1
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-sub', 'spring-2027', 'Sample meeting', 'spring', 2027, 'draft', 1, 1)",
    )
    .run();
  await d1
    .prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-sub', 'u-sub@example.com', 1, 1)",
    )
    .run();
  const submitter = { userId: "u-sub", grants: [] } as unknown as Actor;
  const input = { editionId: "ed-sub", title: "Sample" };

  // No open time and no deadline, so only the status can say it is not open.
  await assert.rejects(dataAccess.abstracts.create(submitter, input), ValidationError);
  await set("submission_open");
  const created = await dataAccess.abstracts.create(submitter, input);
  await set("review");
  await assert.rejects(dataAccess.abstracts.update(submitter, created.id, { title: "Changed" }));
  await set("archived");
  await assert.rejects(dataAccess.abstracts.create(submitter, input));
});

// Book numbering: category order, then title within a category, uncategorized last. The listing, one
// abstract's page, the search and the sitemap all say the same number for the same abstract, and only
// the page reads the body.
test("public abstract numbers agree across the listing, the page, the search and the sitemap", async () => {
  for (const statement of [
    d1.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-numbering', 'u-numbering@example.com', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, abstracts_public_at, created_at, updated_at) VALUES ('ed-n', 'summer-2026', 'Numbering meeting', 'spring', 2031, 'scheduled', 1, 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO abstract_category (id, edition_id, name, sort_order, created_at) VALUES ('cat-z', 'ed-n', 'Zeta topic', 0, 1), ('cat-m', 'ed-n', 'Mu topic', 1, 1)",
    ),
    ...(
      [
        ["n-1", "cat-m", "Banana study", "body-1"],
        ["n-2", null, "Aardvark study", "body-2"],
        ["n-3", "cat-z", "cherry study", "body-3"],
        ["n-4", "cat-z", "Apple study", "body-4"],
        ["n-5", "cat-m", "Apricot study", "body-5"],
      ] as const
    ).map(([id, categoryId, title, body]) =>
      d1
        .prepare(
          "INSERT INTO abstract (id, edition_id, submitter_id, category_id, title, body_text, status, created_at, updated_at) VALUES (?, 'ed-n', 'u-numbering', ?, ?, ?, 'accepted', 1, 1)",
        )
        .bind(id, categoryId, title, body),
    ),
  ]) {
    await statement.run();
  }
  const expected = ["n-4", "n-3", "n-5", "n-1", "n-2"];
  const listing = await dataAccess.publicAbstracts.listForEdition("summer-2026");
  assert.deepEqual(
    listing!.abstracts.map((a) => [a.id, a.number]),
    expected.map((id, i) => [id, i + 1]),
  );
  assert.deepEqual(await dataAccess.publicAbstracts.listIdsForEdition("summer-2026"), expected);
  for (const [i, id] of expected.entries()) {
    const page = await dataAccess.publicAbstracts.getOne("summer-2026", id);
    assert.equal(page?.abstract.number, i + 1);
    assert.equal(page?.abstract.bodyText, `body-${id.slice(2)}`);
    assert.equal(page?.abstract.topic, listing!.abstracts[i].topic);
  }
  const found = (await dataAccess.publicAbstracts.search("study", { meeting: "summer-2026" }))
    .results;
  assert.deepEqual(
    [...found].sort((a, b) => (a.number ?? 0) - (b.number ?? 0)).map((r) => [r.id, r.number]),
    expected.map((id, i) => [id, i + 1]),
  );
  const some = (await dataAccess.publicAbstracts.search("apple", { meeting: "summer-2026" }))
    .results;
  assert.deepEqual(
    some.map((r) => [r.id, r.number]),
    [["n-4", 1]],
  );
  assert.equal(await dataAccess.publicAbstracts.getOne("summer-2026", "missing"), null);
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
