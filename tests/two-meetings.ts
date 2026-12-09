import { after, before } from "node:test";
import { Miniflare } from "miniflare";
import { getDataAccess, type Actor } from "../app/lib/data-access";
import { applyMigrations } from "./d1";

// The data-access layer is the security boundary and every listing is a per-edition query, so both are tested
// against real D1 with the real migrations. Meeting A has more accepted abstracts than D1 binds in one query (100),
// as real meetings do (spring 2026 had 108), and meeting B has its own, which must never show up in A's lists.
let mf: Miniflare;
export let d1: D1Database;
export let dataAccess: ReturnType<typeof getDataAccess>;

export const IN_A = 120;
const IN_B = 3;
export const chairOfA: Actor = {
  userId: "u-chair",
  grants: [{ role: "chair", editionId: "ed-a" }],
} as Actor;
export const author: Actor = { userId: "u-author", grants: [] } as Actor;
export const stranger: Actor = { userId: "u-stranger", grants: [] } as Actor;

// Three accounts (a chair of A, an author, a stranger) and the two meetings with their accepted abstracts, each with
// one author and one affiliation. Called once at the top of each test file that uses them.
export function setUpTwoMeetings() {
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
}
