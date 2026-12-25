import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, FieldErrors } from "../app/lib/data-access";
import { insertUser, openTestData } from "./d1";

// Saving the abstract form: the text and the people land together or not at all, each author keeps their own
// institutions, and a save does not lose who an author is.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const author = { userId: "u-sub", grants: [] } as unknown as Actor;
const chair = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed" }] } as Actor;

const person = (lastName: string, affiliationOrdinals: number[], more = {}) => ({
  firstName: "Ann",
  lastName,
  email: `${lastName.toLowerCase()}@example.com`,
  isPresenting: true,
  isCorresponding: true,
  affiliationOrdinals,
  ...more,
});
const RICE = { institution: "Rice University" };
const text = {
  title: "A study",
  bodyText: "We studied it.",
  level: "graduate" as const,
  categoryId: "cat",
  approvalsConfirmed: true,
};

async function submitted() {
  const { id } = await da.abstracts.create(author, { editionId: "ed", title: "" });
  await da.abstracts.update(author, id, text, {
    affiliations: [RICE],
    authors: [person("Alpha", [1]), person("Beta", [1])],
  });
  await da.abstracts.submit(author, id);
  return id;
}

const authorsOf = async (id: string) =>
  (
    await db
      .prepare(
        "SELECT au.id, last_name AS name, person_id AS person, group_concat(af.institution ORDER BY af.ordinal) AS at FROM author au LEFT JOIN author_affiliation l ON l.author_id = au.id LEFT JOIN affiliation af ON af.id = l.affiliation_id WHERE au.abstract_id = ? GROUP BY au.id ORDER BY au.ordinal",
      )
      .bind(id)
      .all<{ id: string; name: string; person: string | null; at: string | null }>()
  ).results;

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  await db.batch([
    insertUser(db, "u-sub"),
    insertUser(db, "u-chair"),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed', 'spring-2027', 'Meeting', 'spring', 2027, 'submission_open', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('cat', 'ed', 'Topic', 1)",
    ),
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-a', 'Ann Alpha', 1, 1), ('p-b', 'Ann Beta', 1, 1)",
    ),
  ]);
});

after(() => mf.dispose());

test("a blank institution row is dropped without moving an author to another institution", async () => {
  const { id } = await da.abstracts.create(author, { editionId: "ed", title: "" });
  await da.abstracts.update(author, id, text, {
    affiliations: [{ institution: " " }, RICE, { institution: "" }, { institution: "Baylor" }],
    authors: [person("Alpha", [2]), person("Beta", [4]), person("Gamma", [1, 2, 4])],
  });
  assert.deepEqual(
    (await authorsOf(id)).map((a) => [a.name, a.at]),
    [
      ["Alpha", "Rice University"],
      ["Beta", "Baylor"],
      ["Gamma", "Rice University,Baylor"],
    ],
  );
  const edit = await da.abstracts.getForEdit(author, id);
  assert.deepEqual(
    edit.authors.map((a) => a.affiliationOrdinals),
    [[1], [2], [1, 2]],
  );
});

test("the state typed for an institution comes back when the draft is reopened", async () => {
  const { id } = await da.abstracts.create(author, { editionId: "ed", title: "" });
  await da.abstracts.update(
    author,
    id,
    {},
    { affiliations: [{ institution: "Unlisted College", region: "TX" }], authors: [] },
  );
  assert.equal((await da.abstracts.getForEdit(author, id)).affiliations[0].region, "TX");
});

test("formatting nested past any real text is refused with a message, and nothing is saved", async () => {
  const { id } = await da.abstracts.create(author, { editionId: "ed", title: "Kept" });
  const deep = `${"<em>".repeat(60_000)}x`;
  await assert.rejects(da.abstracts.update(author, id, { title: deep }), /nested too deeply/);
  await assert.rejects(da.abstracts.update(author, id, { bodyText: deep }), /nested too deeply/);
  assert.equal((await da.abstracts.get(author, id)).title, "Kept");
  // Ordinary nesting, and any number of line breaks, is not the same thing.
  const fine = `${"<em><sup>".repeat(20)}x${"<br>".repeat(500)}`;
  await da.abstracts.update(author, id, { bodyText: fine });
});

test("an affiliation saved with no state is offered the one on the institution list", async () => {
  await db
    .prepare(
      "INSERT INTO institution (id, name, normalized_name, region, created_at, updated_at) VALUES ('i-reg', 'Region College', 'region college', 'TX', 1, 1)",
    )
    .run();
  const regions = await da.institutions.regionsOf(["Region  College", "Nowhere College"]);
  assert.deepEqual([...regions], [["Region  College", "TX"]]);
});

test("a submitted abstract is not saved as one that could not be submitted, and nothing of it is written", async () => {
  const id = await submitted();
  const before = await authorsOf(id);
  await assert.rejects(
    da.abstracts.update(
      author,
      id,
      { title: "x".repeat(900) },
      {
        affiliations: [],
        authors: [{ firstName: "Only", lastName: "Name" }],
      },
    ),
    (error) =>
      error instanceof FieldErrors &&
      error.fields.map((f) => f.id).join() === "title,affiliations,authors",
  );
  assert.deepEqual(await authorsOf(id), before);
  assert.equal((await da.abstracts.get(author, id)).title, "A study");
  // A chair repairing a field is not held to the rest.
  const fixed = await da.abstracts.update(
    chair,
    id,
    { title: "Fixed" },
    { affiliations: [], authors: [person("Alpha", [])] },
  );
  assert.equal(fixed.title, "Fixed");
});

test("a bad author email refuses the text sent with it", async () => {
  const { id } = await da.abstracts.create(author, { editionId: "ed", title: "First" });
  await assert.rejects(
    da.abstracts.update(
      author,
      id,
      { title: "Second" },
      { affiliations: [], authors: [person("Alpha", [], { email: "nope" })] },
    ),
    /valid email/,
  );
  assert.equal((await da.abstracts.get(author, id)).title, "First");
});

test("an author keeps their row and their person through a save", async () => {
  const id = await submitted();
  await db.batch([
    db
      .prepare("UPDATE author SET person_id = 'p-a' WHERE abstract_id = ? AND last_name = 'Alpha'")
      .bind(id),
    db
      .prepare("UPDATE author SET person_id = 'p-b' WHERE abstract_id = ? AND last_name = 'Beta'")
      .bind(id),
  ]);
  const [alpha, beta] = await authorsOf(id);
  const save = async (authors: ReturnType<typeof person>[]) => {
    await da.abstracts.update(author, id, {}, { affiliations: [RICE], authors });
    return (await authorsOf(id)).map((a) => [a.id, a.name, a.person]);
  };

  // Reordered, with an address in other letters, and a new author between them.
  const [first, added, last] = await save([
    person("Beta", [1], { email: "BETA@example.com" }),
    person("New", [1]),
    person("Alpha", [1]),
  ]);
  assert.deepEqual(first, [beta.id, "Beta", "p-b"]);
  assert.deepEqual(last, [alpha.id, "Alpha", "p-a"]);
  assert.ok(added[0] !== alpha.id && added[0] !== beta.id && added[2] === null);

  // One renamed at the same address, and one with a new address: that row stays, and its person is matched again.
  assert.deepEqual(
    await save([
      person("Alpha-Smith", [1], { email: "alpha@example.com" }),
      person("Beta", [1], { email: "other@example.com" }),
    ]),
    [
      [alpha.id, "Alpha-Smith", "p-a"],
      [beta.id, "Beta", null],
    ],
  );
});

test("two authors who share an address keep their own rows when they change places", async () => {
  const id = await submitted();
  const shared = { email: "lab@example.com" };
  const save = (names: string[]) =>
    da.abstracts.update(
      author,
      id,
      {},
      { affiliations: [RICE], authors: names.map((name) => person(name, [1], shared)) },
    );
  await save(["Alpha", "Beta"]);
  const [alpha, beta] = await authorsOf(id);
  await save(["Beta", "Alpha"]);
  assert.deepEqual(
    (await authorsOf(id)).map((a) => a.id),
    [beta.id, alpha.id],
  );
});
