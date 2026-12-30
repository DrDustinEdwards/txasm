import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AlreadyExistsError,
  ConflictOfInterestError,
  DeadlinePassedError,
  ForbiddenError,
  ValidationError,
  authorMayEdit,
  getActor,
  isAdmin,
  type Actor,
} from "../app/lib/data-access";
import { AWARD_SEARCH_LIMIT } from "../app/lib/data-access/award-recipients";
import { groupByTopic } from "../app/lib/meeting-display";
import { actingBefore } from "./racing-db";
import { IN_A, author, chairOfA, d1, dataAccess, stranger, setUpTwoMeetings } from "./two-meetings";

// The data-access layer is the security boundary; the meetings it is tested against are two-meetings.ts. Account
// deletion and the retention prune are account-retention.test.ts.
setUpTwoMeetings();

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
    dataAccess.abstracts.update(
      chairOfB,
      "b-0",
      {},
      {
        affiliations: [{ institution: "Example College" }],
        authors: [
          { firstName: "Ada", lastName: 42 as unknown as string, affiliationOrdinals: [1] },
        ],
      },
    ),
    ValidationError,
  );
  // A tick is true or false, an affiliation's place counts from one, and a draft lists up to 100 authors.
  const ada = { firstName: "Ada", lastName: "Lovelace" };
  for (const authors of [
    [{ ...ada, isPresenting: "false" as unknown as boolean }],
    [{ ...ada, affiliationOrdinals: [0] }],
    Array.from({ length: 101 }, () => ada),
  ]) {
    await assert.rejects(
      dataAccess.abstracts.update(chairOfB, "b-0", {}, { affiliations: [], authors }),
      ValidationError,
    );
  }
  assert.deepEqual(await lines(), before);

  await dataAccess.abstracts.update(
    chairOfB,
    "b-0",
    {},
    {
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
    },
  );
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

  // Clearing a co-author's address ends their account's link to the abstract; the line itself stays.
  await dataAccess.abstracts.update(
    chairOfB,
    "b-0",
    {},
    {
      affiliations: [{ institution: "Example College" }, { institution: "Sample University" }],
      authors: [
        { firstName: "Ada", lastName: "Lovelace", affiliationOrdinals: [1] },
        { firstName: "Sam", lastName: "Sample", affiliationOrdinals: [2] },
      ],
    },
  );
  const cleared = await d1
    .prepare("SELECT user_id FROM author WHERE abstract_id = 'b-0' AND last_name = 'Sample'")
    .first();
  assert.deepEqual(cleared, { user_id: null });
});

// Deleting an account (/account): the person goes, what they put into a Meeting stays, handed to a
// "Deleted account" user. The list must name every reference to user.id that does not cascade, or the
// delete would fail on a foreign key after Better Auth had already ended the sessions.
test("an author edits an abstract only while it is a draft, submitted or under review; a chair always may", async () => {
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
        "UPDATE abstract SET body_text = 'A body.', level = 'graduate', category_id = 'cat-dec', approvals_confirmed = 1 WHERE id = ?",
      )
      .bind(id),
    d1
      .prepare(
        "INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, is_presenting, is_corresponding, created_at) VALUES ('au-dec', ?, 'Ann', 'Author', 'ann@example.com', 1, 1, 1, 1)",
      )
      .bind(id),
    d1
      .prepare(
        "INSERT INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('af-dec', ?, 1, 'Sample University')",
      )
      .bind(id),
    d1.prepare(
      "INSERT INTO author_affiliation (author_id, affiliation_id) VALUES ('au-dec', 'af-dec')",
    ),
  ]);
  const setStatus = (status: string) =>
    d1.prepare("UPDATE abstract SET status = ? WHERE id = ?").bind(status, id).run();

  // A reviewer assigned while submission is open does not lock the author out: the window does.
  for (const status of ["draft", "submitted", "under_review", "revise"]) {
    await setStatus(status);
    await dataAccess.abstracts.update(submitter, id, { title: `Edit ${status}` });
  }
  for (const status of ["accepted", "rejected", "withdrawn"]) {
    await setStatus(status);
    await assert.rejects(
      dataAccess.abstracts.update(submitter, id, { title: "Late change" }),
      ValidationError,
      status,
    );
    await assert.rejects(
      dataAccess.abstracts.update(submitter, id, {}, {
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
  // The page and the data layer agree: an author may change a draft, submitted or under-review abstract while submission
  // is open, and one sent back for revision until the program is set; accepted, rejected and withdrawn stay read-only.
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
  assert.equal(authorMayEdit(open, "under_review"), true);
  for (const status of ["accepted", "rejected", "withdrawn"] as const) {
    assert.equal(authorMayEdit(open, status), false, status);
  }
  assert.equal(authorMayEdit(afterDeadline, "submitted"), false);
  assert.equal(authorMayEdit(afterDeadline, "under_review"), false);
  assert.equal(authorMayEdit({ ...open, status: "review" }, "under_review"), false);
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
    (await dataAccess.awardRecipients.search(query, { institution })).results
      .map((r) => r.id)
      .sort();
  assert.deepEqual(await ids("50%"), ["ar-1"]);
  assert.deepEqual(await ids("", "Sample_Lab"), ["ar-1"]);
  assert.deepEqual(await ids("50"), ["ar-1", "ar-2"]);
});

test("an award search returns at most its limit and says when there are more", async () => {
  await d1
    .prepare(
      "INSERT INTO award (id, slug, name, created_at, updated_at) VALUES ('aw-many', 'many-award', 'Many Award', 1, 1)",
    )
    .run();
  const insert = (n: number) =>
    d1
      .prepare(
        "INSERT INTO award_recipient (id, award_id, year, person_name, created_at, updated_at) VALUES (?, 'aw-many', '2019', ?, 1, 1)",
      )
      .bind(`ar-many-${n}`, `Manyfold Person ${n}`);
  await d1.batch(Array.from({ length: AWARD_SEARCH_LIMIT }, (_, n) => insert(n)));
  const full = await dataAccess.awardRecipients.search("", { awardSlug: "many-award" });
  assert.equal(full.results.length, AWARD_SEARCH_LIMIT);
  assert.equal(full.more, false);
  await insert(AWARD_SEARCH_LIMIT).run();
  const over = await dataAccess.awardRecipients.search("Manyfold");
  assert.equal(over.results.length, AWARD_SEARCH_LIMIT);
  assert.equal(over.more, true);
});

test("a very long search term returns no results instead of failing the query", async () => {
  for (const char of ["x", "%", "é", "細"]) {
    const long = char.repeat(200);
    assert.deepEqual((await dataAccess.publicAbstracts.search(long)).results, []);
    assert.deepEqual(await dataAccess.awardRecipients.search(long), { results: [], more: false });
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
  await assert.rejects(
    dataAccess.abstracts.update(submitter, created.id, { title: "Changed" }),
    DeadlinePassedError,
  );
  await set("archived");
  await assert.rejects(dataAccess.abstracts.create(submitter, input), DeadlinePassedError);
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
    // Its neighbors are the abstracts the meeting's page lists before and after it, by topic.
    const ordered = groupByTopic(listing!.abstracts).flatMap((g) => g.abstracts);
    const at = ordered.findIndex((a) => a.id === id);
    assert.equal(page?.prev?.id ?? null, ordered[at - 1]?.id ?? null, id);
    assert.equal(page?.next?.id ?? null, ordered[at + 1]?.id ?? null, id);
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

// A work on the program twice (a talk and a poster, each its own abstract and number) has one page for search: both
// pages name the other slot, the second points its canonical at the first, and the sitemap lists only the first. Another
// abstract that only shares the title is its own work.
test("the same work on a meeting's program twice names both slots and has one canonical page", async () => {
  for (const statement of [
    d1.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-twins', 'u-twins@example.com', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, abstracts_public_at, created_at, updated_at) VALUES ('ed-t', 'twins-2031', 'Twins meeting', 'fall', 2031, 'scheduled', 1, 1, 1)",
    ),
    ...(
      [
        ["t-talk", "GO1", "oral", "Quorum sensing in <em>Vibrio</em>", "<p>Vibrio signals.</p>"],
        ["t-poster", "GP34", "poster", "Quorum  sensing in Vibrio", "<p>Vibrio  signals.</p>"],
        ["t-other", "GP35", "poster", "Biofilms on catheters", "<p>Catheters.</p>"],
        // Another lab's poster with the same title but its own text is a work of its own.
        ["t-namesake", "GP36", "poster", "Quorum sensing in Vibrio", "<p>A different study.</p>"],
        // Two with one title and no text are not known to be one work.
        ["t-bare-1", "GP37", "poster", "To be announced", ""],
        ["t-bare-2", "GP38", "poster", "To be announced", ""],
      ] as const
    ).map(([id, code, format, title, body]) =>
      d1
        .prepare(
          "INSERT INTO abstract (id, edition_id, submitter_id, title, body_text, code, format, level, status, created_at, updated_at) VALUES (?, 'ed-t', 'u-twins', ?, ?, ?, ?, 'graduate', 'accepted', 1, 1)",
        )
        .bind(id, title, body, code, format),
    ),
  ]) {
    await statement.run();
  }
  const ids = await dataAccess.publicAbstracts.listIdsForEdition("twins-2031");
  const listing = await dataAccess.publicAbstracts.listForEdition("twins-2031");
  const order = listing!.abstracts
    .map((a) => a.id)
    .filter((id) => id === "t-talk" || id === "t-poster");
  const [first, second] = order;
  assert.deepEqual(
    [...ids!].sort(),
    [first, "t-bare-1", "t-bare-2", "t-namesake", "t-other"].sort(),
  );
  const [a, b, other, namesake] = await Promise.all(
    [first, second, "t-other", "t-namesake"].map((id) =>
      dataAccess.publicAbstracts.getOne("twins-2031", id),
    ),
  );
  // The canonical one is the first in book order: the lower book number.
  assert.ok(a!.abstract.number < b!.abstract.number);
  // Withdrawn between the reads: its twin does not answer at its address.
  const racing = actingBefore(d1, /"body_text" from/, () =>
    d1.prepare("UPDATE abstract SET status = 'withdrawn' WHERE id = ?").bind(first).run(),
  );
  assert.equal(await racing.publicAbstracts.getOne("twins-2031", first), null);
  await d1.prepare("UPDATE abstract SET status = 'accepted' WHERE id = ?").bind(first).run();
  assert.deepEqual(namesake!.alsoPresented, []);
  assert.equal(namesake!.canonicalId, "t-namesake");
  assert.deepEqual(
    a!.alsoPresented.map((t) => t.id),
    [second],
  );
  assert.deepEqual(
    b!.alsoPresented.map((t) => t.id),
    [first],
  );
  assert.equal(a!.canonicalId, first);
  assert.equal(b!.canonicalId, first);
  assert.deepEqual(other!.alsoPresented, []);
  assert.equal(other!.canonicalId, "t-other");
});
