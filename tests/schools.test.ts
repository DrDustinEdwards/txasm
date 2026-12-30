import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import {
  currentNames,
  institutionReader,
  schoolReader,
} from "../app/lib/data-access/people-institutions";
import { institutionKey } from "../app/lib/data-access/people-names";
import { getDb } from "../app/db/index.server";
import { openTestData } from "./d1";

// The school list (migration 0093, docs/schools.md): every school by its current name, its email domains, and the other
// ways it is written beside it, former names with the last year they were used. The member list's use of it is in
// member-list.test.ts.
let mf: Miniflare;
let schools: { env: Env; da: Awaited<ReturnType<typeof openTestData>>["da"] };
const chair: Actor = { userId: "u-chair", grants: [{ role: "admin", editionId: null }] } as Actor;

before(async () => {
  const opened = await openTestData();
  mf = opened.mf;
  schools = { env: { DB: await mf.getD1Database("DB") } as unknown as Env, da: opened.da };
});

after(() => mf.dispose());

test("a line is read by the school list: a city is never a campus, and a school printed anywhere in it counts", () => {
  const read = institutionReader(
    [{ alias: "UTSA", name: "University of Texas at San Antonio" }],
    [
      { name: "University of North Texas" },
      { name: "University of Texas at Austin" },
      { name: "University of Texas at San Antonio" },
      { name: "Texas A&M University" },
      { name: "Texas A&M University-San Antonio" },
    ],
    [
      { domain: "unt.edu", name: "University of North Texas" },
      { domain: "my.unt.edu", name: "University of North Texas" },
      { domain: "tamu.edu", name: "Texas A&M University" },
      { domain: "jaguar.tamu.edu", name: "Texas A&M University-San Antonio" },
    ],
  );
  const printed = (line: string | null, emails: string[] = []) => read(line, emails).printed;
  assert.equal(printed("University of North Texas, Denton, USA"), "University of North Texas");
  assert.equal(printed("University of North Texas Denton"), "University of North Texas");
  // "University of Texas, Austin" is a campus because the list holds "University of Texas at Austin".
  assert.equal(
    read("University of Texas, Austin, TX").key,
    read("University of Texas at Austin").key,
  );
  assert.equal(
    printed(
      "South Texas Center for Emerging Infectious Diseases (STCEID) The University of Texas at San Antonio",
    ),
    "University of Texas at San Antonio",
  );
  assert.equal(printed("Texas A&M University, School of Medicine"), "Texas A&M University");
  assert.equal(printed("UTSA Department of Biology"), "University of Texas at San Antonio");
  // No school on the list in the line: the address decides, the list's own subdomain before its parent's.
  assert.equal(printed(null, ["someone@my.unt.edu"]), "University of North Texas");
  assert.equal(
    printed("Department of Pathology, Galveston", ["a@gmail.com", "a@ag.tamu.edu"]),
    "Texas A&M University",
  );
  assert.equal(printed(null, ["a@jaguar.tamu.edu"]), "Texas A&M University-San Antonio");
  // A school the line names is not overruled by the address.
  assert.equal(printed("University of North Texas", ["a@tamu.edu"]), "University of North Texas");
  assert.equal(printed(null, ["a@gmail.com"]), "");
});

test("a former name reads as the school's current name, and its records keep the old one", async () => {
  const read = await schoolReader(getDb(schools.env));
  assert.equal(read("Texas A&M University-Commerce").printed, "East Texas A&M University");
  assert.equal(read("Houston Baptist University").printed, "Houston Christian University");
  assert.equal(
    read("Department of Biology, University of Texas Health Science Center at Tyler, Tyler, TX")
      .printed,
    "University of Texas at Tyler",
  );
  // A chain: migration 0075 made this spelling another name of UT Health Science Center at San Antonio, and 0093 makes
  // that a former name of UTSA, so the old spelling reads through to the current school.
  assert.equal(read("UT Health San Antonio").printed, "University of Texas at San Antonio");
  const aliases = await schools.da.institutionAliases.list(chair);
  assert.equal(aliases.find((a) => a.alias === "Texas A&M University-Commerce")?.formerUntil, 2024);
  assert.equal(aliases.find((a) => a.alias === "UTSA")?.formerUntil, null);
  // Every other name reads through to a current name, which is never itself another name.
  const spellings = new Set(aliases.map((a) => institutionKey(a.alias)));
  const ends = [...currentNames(aliases).values()].map(institutionKey);
  assert.deepEqual(
    ends.filter((key) => spellings.has(key)),
    [],
  );
});

test("a long chain of renames reads through to its end, and a circle stops", () => {
  const chain = Array.from({ length: 8 }, (_, i) => ({
    alias: `School ${i}`,
    name: `School ${i + 1}`,
  }));
  assert.equal(currentNames(chain).get(institutionKey("School 0")), "School 8");
  const circle = [
    { alias: "North", name: "South" },
    { alias: "South", name: "North" },
  ];
  assert.equal(currentNames(circle).size, 2);
});

test("the autocomplete offers current names only, found by any of a school's names", async () => {
  const names = async (q: string) =>
    (await schools.da.institutions.search(chair, q)).map((r) => r.name);
  assert.ok((await names("UTSA")).includes("University of Texas at San Antonio"));
  const commerce = await names("Commerce");
  assert.ok(commerce.includes("East Texas A&M University"));
  assert.ok(!commerce.some((n) => n.includes("Commerce")));
  assert.ok(!(await names("UTHealth")).includes("UTHealth Houston"));
  // A submitted former name finds the current school and adds nothing to the list.
  const row = await schools.da.institutions.ensure(chair, { name: "Houston Baptist University" });
  assert.equal(row.name, "Houston Christian University");
  const added = await schools.env.DB.prepare(
    "SELECT count(*) AS n FROM institution WHERE normalized_name = 'houston baptist university'",
  ).first<{ n: number }>();
  assert.equal(added?.n, 0);
  // When the current school is not on the list yet, it is added under its current name.
  await schools.env.DB.prepare(
    "DELETE FROM institution WHERE normalized_name = 'houston christian university'",
  ).run();
  const again = await schools.da.institutions.ensure(chair, { name: "Houston Baptist University" });
  assert.equal(again.name, "Houston Christian University");
  // An admin's former name carries its last year, and a year that cannot be is refused.
  await assert.rejects(
    schools.da.institutionAliases.create(chair, {
      alias: "Old Example College",
      name: "Example University",
      formerUntil: 3000,
    }),
    /last year/,
  );
  const made = await schools.da.institutionAliases.create(chair, {
    alias: "Old Example College",
    name: "Example University",
    formerUntil: 1999,
  });
  assert.equal(made.formerUntil, 1999);
  assert.ok((await names("Example")).includes("Example University"));
  assert.ok(!(await names("Example")).includes("Old Example College"));
});
