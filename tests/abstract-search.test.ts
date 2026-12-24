import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Miniflare } from "miniflare";
import { openTestData } from "./d1";

// Public abstract search (migration 0057, the FTS5 index over a plain-text copy): a full name, any word order, no
// markup, accents folded, paging with a total, and the index kept current by its triggers and rebuilt by the backfill.
let mf: Miniflare;
let d1: D1Database;
let da: Awaited<ReturnType<typeof openTestData>>["da"];

const run = (sql: string, ...values: unknown[]) =>
  d1
    .prepare(sql)
    .bind(...values)
    .run();

async function abstract(
  id: string,
  title: string,
  authors: [string, string][],
  opts: {
    body?: string;
    status?: string;
    topic?: string;
    level?: string;
    institution?: string;
  } = {},
) {
  await run(
    "INSERT INTO abstract (id, edition_id, submitter_id, category_id, title, body_text, level, status, created_at, updated_at) VALUES (?, 'ed-s', 'u-s', ?, ?, ?, ?, ?, 1, 1)",
    id,
    opts.topic ?? null,
    title,
    opts.body ?? null,
    opts.level ?? null,
    opts.status ?? "accepted",
  );
  for (const [i, [first, last]] of authors.entries()) {
    await run(
      "INSERT INTO author (id, abstract_id, first_name, last_name, ordinal, is_presenting, created_at) VALUES (?, ?, ?, ?, ?, ?, 1)",
      `${id}-au${i}`,
      id,
      first,
      last,
      i + 1,
      i === 0 ? 1 : 0,
    );
  }
  if (opts.institution) {
    await run(
      "INSERT INTO affiliation (id, abstract_id, ordinal, institution) VALUES (?, ?, 1, ?)",
      `${id}-af`,
      id,
      opts.institution,
    );
  }
}

const ids = async (query: string, filters = {}, page = 1) =>
  (await da.publicAbstracts.search(query, filters, page)).results.map((r) => r.id).sort();

before(async () => {
  ({ mf, da } = await openTestData());
  d1 = await mf.getD1Database("DB");
  await run(
    "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-s', 's@example.com', 1, 1)",
  );
  await run(
    "INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, created_at, updated_at) VALUES ('ed-s', 'fall-2026', 'Fall 2026', 'fall', 2026, 'archived', 2000, 1, 1), ('ed-o', 'fall-2020', 'Fall 2020', 'fall', 2020, 'archived', 1000, 1, 1)",
  );
  await run(
    "INSERT INTO abstract_category (id, edition_id, name, sort_order, created_at) VALUES ('cat-m', 'ed-s', 'Medical Microbiology', 0, 1)",
  );
  await abstract(
    "a-lps",
    "Lipopolysaccharide remodeling as an <em>antibiotic</em> resistance mechanism",
    [
      ["Ella", "Stanley"],
      ["Jose", "Núñez"],
    ],
    {
      body: "We study CO<sub>2</sub> &amp; membranes.",
      topic: "cat-m",
      institution: "Baylor University",
    },
  );
  await abstract("a-emerge", "Emerging pathogens in Texas", [["Sam", "Rivera"]], {
    level: "graduate",
  });
  await abstract("a-stan", "Ella who? A different study", [["Stan", "Ellis"]]);
  await abstract("a-draft", "Antibiotic resistance draft", [["Ella", "Stanley"]], {
    status: "draft",
  });
});

after(() => mf.dispose());

test("a full name finds the abstract, whichever order its words come in", async () => {
  assert.deepEqual(await ids("Ella Stanley"), ["a-lps"]);
  assert.deepEqual(await ids("stanley ella"), ["a-lps"]);
  assert.deepEqual(await ids("Stanley"), ["a-lps"]);
});

test("word order does not matter and every word is required", async () => {
  assert.deepEqual(await ids("antibiotic resistance"), ["a-lps"]);
  assert.deepEqual(await ids("resistance antibiotic"), ["a-lps"]);
  assert.deepEqual(await ids("resistance giraffe"), []);
  assert.deepEqual(await ids("antibio"), ["a-lps"]);
});

test("the markup stored in a title is not searchable", async () => {
  const stored = await d1
    .prepare("SELECT title FROM abstract WHERE id = 'a-lps'")
    .first<{ title: string }>();
  assert.match(stored!.title, /<em>/);
  // "em" is a word prefix like any other (it finds "Emerging"), but the <em> around "antibiotic" is not a word.
  assert.deepEqual(await ids("<em>"), ["a-emerge"]);
  assert.deepEqual(await ids("em"), ["a-emerge"]);
  assert.deepEqual(await ids("<sub> <em>"), []);
  const index = await d1
    .prepare("SELECT title, body FROM abstract_search WHERE abstract_id = 'a-lps'")
    .first<{ title: string; body: string }>();
  assert.ok(!/[<>]|&amp;/.test(index!.title + index!.body), "the plain-text copy holds no markup");
  // The text around the markup still is, and a body entity reads as its character.
  assert.deepEqual(await ids("CO2"), ["a-lps"]);
  assert.deepEqual(await ids("membranes"), ["a-lps"]);
});

test("accents and case are folded, institutions and topics are searched", async () => {
  assert.deepEqual(await ids("nunez"), ["a-lps"]);
  assert.deepEqual(await ids("NÚÑEZ"), ["a-lps"]);
  assert.deepEqual(await ids("baylor"), ["a-lps"]);
  assert.deepEqual(await ids("medical microbiology"), ["a-lps"]);
});

test("only accepted abstracts of public editions are found; filters combine with the text", async () => {
  assert.deepEqual(await ids("ella"), ["a-lps", "a-stan"]);
  assert.deepEqual(await ids("resistance draft"), []);
  assert.deepEqual(await ids("", { level: "graduate" }), ["a-emerge"]);
  assert.deepEqual(await ids("ella", { meeting: "fall-2020" }), []);
});

test("a hyphenated word and its closed form find each other", async () => {
  await abstract("a-closed", "Nontuberculous mycobacteria in pond water", [["Ada", "Okoye"]]);
  await abstract("a-hyphen", "Non-tuberculous mycobacteria in shower heads", [["Bo", "Lindqvist"]]);
  for (const query of ["nontuberculous", "non-tuberculous", "Non\u2010tuberculous mycobacteria"]) {
    assert.deepEqual(await ids(query), ["a-closed", "a-hyphen"], query);
  }
  await run("DELETE FROM abstract WHERE id IN ('a-closed', 'a-hyphen')");
});

test("text without a word matches nothing and a search operator is plain text", async () => {
  assert.deepEqual(await ids("%%%"), []);
  assert.deepEqual(await ids('"'), []);
  assert.deepEqual(await ids("ella OR emerging"), []);
  assert.deepEqual(await ids("title:ella"), []);
  assert.deepEqual(await ids("x".repeat(300)), []);
});

test("a result names its presenting author and carries the code or the book number", async () => {
  const [hit] = (await da.publicAbstracts.search("Stanley")).results;
  assert.equal(hit.presentingAuthorName, "Ella Stanley");
  assert.equal(hit.topic, "Medical Microbiology");
  assert.equal(hit.code, null);
  assert.equal(typeof hit.number, "number");
});

test("the index follows edits to an abstract, its authors and its topic, and its deletion", async () => {
  await run("UPDATE author SET last_name = 'Stanton' WHERE id = 'a-lps-au0'");
  assert.deepEqual(await ids("Ella Stanley"), []);
  assert.deepEqual(await ids("Ella Stanton"), ["a-lps"]);
  await run("UPDATE abstract_category SET name = 'Clinical Microbiology' WHERE id = 'cat-m'");
  assert.deepEqual(await ids("medical"), []);
  assert.deepEqual(await ids("clinical"), ["a-lps"]);
  await run("UPDATE abstract SET title = 'Plain title' WHERE id = 'a-lps'");
  assert.deepEqual(await ids("lipopolysaccharide"), []);
  await run("DELETE FROM abstract WHERE id = 'a-lps'");
  assert.deepEqual(await ids("Stanton"), []);
  assert.equal(
    (await d1
      .prepare("SELECT count(*) AS n FROM abstract_search WHERE abstract_id = 'a-lps'")
      .first<{ n: number }>())!.n,
    0,
  );
});

test("the backfill migration indexes abstracts that have no search row yet", async () => {
  await run("DELETE FROM abstract_search");
  assert.deepEqual(await ids("emerging"), []);
  const sql = readFileSync(
    new URL("../drizzle/0057_abstract_search_backfill.sql", import.meta.url),
    "utf8",
  );
  await d1.prepare(sql.replace(/^--.*$/gm, "")).run();
  assert.deepEqual(await ids("emerging"), ["a-emerge"]);
  // Run again it adds nothing.
  await d1.prepare(sql.replace(/^--.*$/gm, "")).run();
  assert.equal(
    (await d1.prepare("SELECT count(*) AS n FROM abstract_search").first<{ n: number }>())!.n,
    3,
  );
  await run("INSERT INTO abstract_fts (abstract_fts) VALUES ('integrity-check')");
});

test("results come a page of 50 at a time with the total, and the backfill of 2,039 abstracts is quick", async () => {
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < 2039; i++) {
    statements.push(
      d1
        .prepare(
          "INSERT INTO abstract (id, edition_id, submitter_id, title, body_text, status, created_at, updated_at) VALUES (?, ?, 'u-s', ?, ?, 'accepted', 1, 1)",
        )
        .bind(
          `bulk-${i}`,
          i % 2 ? "ed-s" : "ed-o",
          `Bulk title ${i} biofilm`,
          "lorem ipsum dolor sit amet ".repeat(120),
        ),
    );
  }
  for (let i = 0; i < statements.length; i += 100) await d1.batch(statements.slice(i, i + 100));
  await run("DELETE FROM abstract_search");
  const sql = readFileSync(
    new URL("../drizzle/0057_abstract_search_backfill.sql", import.meta.url),
    "utf8",
  );
  const started = Date.now();
  await d1.prepare(sql.replace(/^--.*$/gm, "")).run();
  const backfillMs = Date.now() - started;
  assert.ok(backfillMs < 10_000, `backfill took ${backfillMs} ms`);

  const first = await da.publicAbstracts.search("biofilm");
  assert.equal(first.total, 2039);
  assert.equal(first.results.length, 50);
  assert.equal(first.pageSize, 50);
  const last = await da.publicAbstracts.search("biofilm", {}, 41);
  assert.equal(last.page, 41);
  assert.equal(last.results.length, 39);
  const seen = new Set(
    [...first.results, ...(await da.publicAbstracts.search("biofilm", {}, 2)).results].map(
      (r) => r.id,
    ),
  );
  assert.equal(seen.size, 100);
  const timed = Date.now();
  await da.publicAbstracts.search("lorem ipsum biofilm");
  assert.ok(Date.now() - timed < 2_000);
});
