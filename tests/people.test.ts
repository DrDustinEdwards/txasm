import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { ForbiddenError, ValidationError } from "../app/lib/data-access/core";
import {
  institutionKey,
  namedInstitution,
  normalizeName,
  sameButMiddle,
  sameName,
  splitAuthorName,
  splitPersonName,
} from "../app/lib/data-access/people-names";
import { openTestData } from "./d1";

// People (migration 0047): one record per human, linked beside the printed names on officer rows, award recipients and
// mentors. Matching links the same full name with a compatible institution and reports everything else for review.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const nobody: Actor = { userId: "u-x", grants: [] } as Actor;

before(async () => {
  ({ mf, da } = await openTestData());
});

after(() => mf.dispose());

const officer = (name: string, affiliation: string | null, role = "Treasurer") =>
  da.branchOfficers.create(admin, { section: "past", role, name, affiliation });

test("names compare without accents, titles, suffixes or punctuation, and 'Last, First' flips", () => {
  assert.equal(normalizeName("Dr. José Ñuñez, Jr."), "jose nunez");
  assert.equal(normalizeName("Quillfeather, Zed"), "zed quillfeather");
  assert.equal(normalizeName("  Mary-Ann  O'Neil "), "maryann oneil");
  assert.deepEqual(splitPersonName("Anna van der Berg"), {
    givenName: "Anna",
    familyName: "van der Berg",
  });
  assert.deepEqual(splitPersonName("Quillfeather, Zed"), {
    givenName: "Zed",
    familyName: "Quillfeather",
  });
});

test("two names are one but for a middle name when the first and last words agree and the middles fit", () => {
  assert.ok(sameButMiddle("kit r ashby", "kit ashby"));
  assert.ok(sameButMiddle("kit rowan ashby", "kit r ashby"));
  assert.ok(sameButMiddle("kit ashby", "kit ashby"));
  assert.ok(!sameButMiddle("kit rowan ashby", "kit ruth ashby"));
  assert.ok(!sameButMiddle("kit r ashby", "kitt ashby"));
  assert.ok(!sameButMiddle("kit r q ashby", "kit r ashby"));
  assert.ok(!sameButMiddle("anna van berg", "anna berg"));
  assert.ok(!sameButMiddle("k r ashby", "k ashby"));
});

test("only an admin can match people", async () => {
  await assert.rejects(da.people.linkOfficersAndAwardees(nobody), ForbiddenError);
  await assert.rejects(da.people.list(nobody), ForbiddenError);
});

test("the same name at one institution is one person; different institutions wait for review", async () => {
  const a = await officer("Zed Quillfeather", "Texas A&M University");
  const b = await officer("Zed Quillfeather", "Texas A&M University", "Councilor");
  const c = await officer("Pat Qwerty", "Rice University");
  const d = await officer("Pat Qwerty", "University of Houston");
  const award = await da.awards.create(admin, { name: "Sample", slug: "sample", sortOrder: 0 });
  const recipient = await da.awardRecipients.create(admin, {
    awardId: award.id,
    year: "2019",
    personName: "Zed Quillfeather",
    institution: "Texas A&M University",
    mentor: "Ana Qmentor",
  });

  const report = await da.people.linkOfficersAndAwardees(admin);
  const rows = await da.branchOfficers.listAll(admin);
  const byId = new Map(rows.map((r) => [r.id, r.personId]));
  assert.ok(byId.get(a.id));
  assert.equal(byId.get(a.id), byId.get(b.id));
  assert.equal(byId.get(c.id), null);
  assert.equal(byId.get(d.id), null);
  assert.ok(
    report.suggestions.some(
      (s) => s.reason === "different institutions" && s.names[0] === "Pat Qwerty",
    ),
  );

  const people = await da.people.list(admin, "Quillfeather");
  assert.equal(people.length, 1);
  const detail = await da.people.get(admin, people[0].id);
  assert.equal(detail.officers.length, 2);
  assert.equal(detail.awards.length, 1);
  assert.equal(detail.awards[0].id, recipient.id);
  assert.equal(detail.person.institution, "Texas A&M University");
  const mentors = await da.people.list(admin, "Qmentor");
  assert.equal(mentors.length, 1);
  assert.equal((await da.people.get(admin, mentors[0].id)).mentored.length, 1);
});

test("running the match again changes nothing", async () => {
  const before = (await da.people.list(admin, "", 500)).length;
  const report = await da.people.linkOfficersAndAwardees(admin);
  assert.equal(report.created, 0);
  assert.equal(report.linked, 0);
  assert.equal((await da.people.list(admin, "", 500)).length, before);
});

test("near spellings and a middle initial are suggested, never linked", async () => {
  await officer("Pietro Qjurtshuk", "University of Houston", "Archivist");
  await officer("Pietro Qjurushuk", "University of Houston", "Archivist");
  await officer("Thomas Qmatney", "Baylor University", "Archivist");
  await officer("Thomas S. Qmatney", "Baylor University", "Archivist");
  const report = await da.people.linkOfficersAndAwardees(admin);
  assert.ok(
    report.suggestions.some(
      (s) => s.reason === "near spelling" && s.names.includes("Pietro Qjurtshuk"),
    ),
  );
  assert.ok(report.suggestions.some((s) => s.reason === "middle name or initial"));
  assert.equal((await da.people.list(admin, "Qjurtshuk")).length, 1);
  assert.equal((await da.people.list(admin, "Qjurushuk")).length, 1);
});

test("a merge moves the printed rows and a split takes back the loser's own", async () => {
  const [one] = await da.people.list(admin, "Qjurtshuk");
  const [two] = await da.people.list(admin, "Qjurushuk");
  await da.people.merge(admin, one.id, two.id);
  assert.equal((await da.people.get(admin, one.id)).officers.length, 2);
  assert.equal((await da.people.list(admin, "Qjurushuk")).length, 0);
  // Merged spellings now read as the winner's, so a new row with the old spelling joins the winner.
  await officer("Pietro Qjurushuk", "University of Houston", "Councilor");
  await da.people.linkOfficersAndAwardees(admin);
  assert.equal((await da.people.get(admin, one.id)).officers.length, 3);

  await da.people.split(admin, two.id);
  assert.equal((await da.people.get(admin, one.id)).officers.length, 1);
  assert.equal((await da.people.get(admin, two.id)).officers.length, 2);
  assert.equal((await da.people.list(admin, "Qjurushuk")).length, 1);
});

test("an ORCID must be well formed", async () => {
  const [p] = await da.people.list(admin, "Quillfeather");
  await assert.rejects(da.people.update(admin, p.id, { orcid: "12345" }), ValidationError);
  const updated = await da.people.update(admin, p.id, { orcid: "0000-0002-1825-0097" });
  assert.equal(updated.orcid, "0000-0002-1825-0097");
});

test("an address typed on a line is on file only once an admin files that one", async () => {
  const people = { userId: "u-people", grants: [], areas: ["people", "content"] } as never;
  const line = await da.branchOfficers.create(people, {
    section: "past",
    role: "Archivist",
    name: "Una Qtyped",
    affiliation: "Baylor University",
    email: "una.qtyped@example.edu",
  });
  // One address typed on two people's lines is neither's to file.
  const sharing = [];
  for (const name of ["Vera Qshared", "Wim Qshared"]) {
    sharing.push(
      await da.branchOfficers.create(people, {
        section: "past",
        role: "Archivist",
        name,
        affiliation: "Baylor University",
        email: "office.qshared@example.edu",
      }),
    );
  }
  await da.people.linkOfficersAndAwardees(admin);
  await assert.rejects(da.people.collectEmails(people), ForbiddenError);
  const { waiting } = await da.people.collectEmails(admin);
  assert.equal(
    waiting.some((w) => w.email === "office.qshared@example.edu"),
    false,
  );
  for (const row of sharing) await da.branchOfficers.remove(admin, row.id);
  assert.deepEqual(
    waiting.filter((w) => w.name === "Una Qtyped"),
    [
      {
        name: "Una Qtyped",
        email: "una.qtyped@example.edu",
        personId: waiting.find((w) => w.name === "Una Qtyped")?.personId,
      },
    ],
  );
  const una = waiting.find((w) => w.name === "Una Qtyped");
  assert.ok(una);
  // Filing another address leaves this one waiting.
  await da.people.collectEmails(admin, ["someone-else:una.qtyped@example.edu"]);
  assert.equal(await da.people.recordForEmail("una.qtyped@example.edu"), null);
  await da.people.collectEmails(admin, [`${una.personId}:${una.email}`]);
  assert.equal(
    (await da.people.recordForEmail("una.qtyped@example.edu"))?.person.displayName,
    "Una Qtyped",
  );
  await da.branchOfficers.remove(admin, line.id);
});

test("a signed-in address finds its person's record; an unknown address finds none", async () => {
  await da.branchOfficers.create(admin, {
    section: "past",
    role: "Archivist",
    name: "Ivo Qsignin",
    affiliation: "Baylor University",
    email: "Ivo.Qsignin@example.edu",
    termStart: 2011,
    termEnd: 2013,
  });
  await da.people.linkOfficersAndAwardees(admin);
  await da.people.collectEmails(
    admin,
    (await da.people.collectEmails(admin)).waiting.map((w) => `${w.personId}:${w.email}`),
  );
  const record = await da.people.recordForEmail("ivo.qsignin@EXAMPLE.edu");
  assert.equal(record?.person.displayName, "Ivo Qsignin");
  assert.equal(record?.officers.length, 1);
  assert.equal(await da.people.recordForEmail("nobody@example.edu"), null);

  // After a merge the old address reaches the winner's record.
  const [winner] = await da.people.list(admin, "Quillfeather");
  const [loser] = await da.people.list(admin, "Qsignin");
  await da.people.merge(admin, winner.id, loser.id);
  assert.equal((await da.people.recordForEmail("ivo.qsignin@example.edu"))?.person.id, winner.id);
});

test("an author name keeps a generational suffix with the family name and the shared particles", () => {
  assert.deepEqual(splitAuthorName("John Smith Jr."), { firstName: "John", lastName: "Smith Jr." });
  assert.deepEqual(splitAuthorName("Ana Cruz, III"), { firstName: "Ana", lastName: "Cruz III" });
  assert.deepEqual(splitAuthorName("Maria de la Cruz"), {
    firstName: "Maria",
    lastName: "de la Cruz",
  });
  assert.deepEqual(splitAuthorName("Ludwig van der Berg"), {
    firstName: "Ludwig",
    lastName: "van der Berg",
  });
  assert.deepEqual(splitAuthorName("Madonna"), { firstName: "", lastName: "Madonna" });
});

test("a surname that ends like a suffix keeps its ending", () => {
  assert.deepEqual(splitPersonName("Hassan Nasr"), { givenName: "Hassan", familyName: "Nasr" });
  assert.deepEqual(splitPersonName("Ahmed Hamd"), { givenName: "Ahmed", familyName: "Hamd" });
  assert.deepEqual(splitPersonName("Jo Smith Jr."), { givenName: "Jo", familyName: "Smith" });
  assert.deepEqual(splitPersonName("Jo Smith, PhD"), { givenName: "Jo", familyName: "Smith" });
  assert.deepEqual(splitPersonName("Professor Jane Doe"), { givenName: "Jane", familyName: "Doe" });
  assert.deepEqual(splitAuthorName("Hassan Nasr"), { firstName: "Hassan", lastName: "Nasr" });
});

test("names in other scripts, and letters that do not decompose, keep their own keys", () => {
  assert.equal(normalizeName("Søren Kierkegaard"), normalizeName("Soren Kierkegaard"));
  assert.equal(normalizeName("Bolesław Prus"), "boleslaw prus");
  assert.notEqual(normalizeName("李明"), "");
  assert.notEqual(normalizeName("李明"), normalizeName("王芳"));
  assert.equal(sameName("李明", "王芳"), false);
  assert.equal(sameName("李明", " 李明 "), true);
  assert.equal(sameName("...", "---"), false);
  assert.equal(institutionKey("Universidad de Córdoba"), "universidad de cordoba");
  assert.notEqual(institutionKey("北京大学"), "");
});

test("a mentor field that names several people is not made into one person", async () => {
  const award = await da.awards.create(admin, { name: "Pairs", slug: "pairs", sortOrder: 0 });
  let n = 0;
  for (const mentor of [
    "Katy Qpatras/Anthony Qmaresso",
    "Sin Min Qmak and Megan Qromeo",
    "Qreitzer & Qhogins",
    "Dana Qone; Eli Qtwo",
  ]) {
    await da.awardRecipients.create(admin, {
      awardId: award.id,
      year: "2021",
      personName: `Student Qpair${(n += 1)}`,
      institution: "Baylor University",
      mentor,
    });
  }
  // One mentor, for contrast: a person is still made.
  await da.awardRecipients.create(admin, {
    awardId: award.id,
    year: "2021",
    personName: "Student Alone",
    institution: "Baylor University",
    mentor: "Una Qalone",
  });
  const report = await da.people.linkOfficersAndAwardees(admin);
  const names = (await da.people.list(admin, "", 500)).map((p) => p.displayName);
  assert.ok(names.includes("Una Qalone"));
  assert.ok(!names.some((n) => /Qpatras|Qmak|Qreitzer|Qone/.test(n)));
  const unmatched = report.suggestions.filter((s) => s.reason === "several names in one field");
  assert.equal(unmatched.length, 4);
  const db = await mf.getD1Database("DB");
  const linked = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM award_recipient WHERE mentor LIKE '%Qpatras%' AND mentor_person_id IS NOT NULL",
    )
    .first<{ n: number }>();
  assert.equal(linked?.n, 0);
});

test("renaming a person records the new spelling, so a printed row with it finds them", async () => {
  await officer("Jon Qrename", "Baylor University", "Archivist");
  await da.people.linkOfficersAndAwardees(admin);
  const [p] = await da.people.list(admin, "Qrename");
  await da.people.update(admin, p.id, { displayName: "Jonathan Qrename" });
  await officer("Jonathan Qrename", "Baylor University", "Secretary");
  const again = await da.people.linkOfficersAndAwardees(admin);
  assert.equal(again.created, 0);
  assert.equal((await da.people.list(admin, "Qrename")).length, 1);
});

test("two merges of one person that run together take effect once", async () => {
  await officer("Ann Qwinner", "Rice University", "Chair");
  await officer("Bob Qloser", "Rice University", "Chair");
  await officer("Cy Qother", "Rice University", "Chair");
  await da.people.linkOfficersAndAwardees(admin);
  const id = async (name: string) => (await da.people.list(admin, name))[0].id;
  const [winner, loser, rival] = [await id("Qwinner"), await id("Qloser"), await id("Qother")];
  const results = await Promise.allSettled([
    da.people.merge(admin, winner, loser),
    da.people.merge(admin, rival, loser),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  const merged = await da.people.get(admin, loser);
  assert.ok([winner, rival].includes(merged.mergedInto?.id as string));
});

// A printed affiliation carries the department, city, state, country and postal code; the institution is one part.
test("namedInstitution reads a printed affiliation down to its institution", () => {
  const cases: [string, string][] = [
    ["Baylor University", "Baylor University"],
    ["Rice University, Houston, USA.", "Rice University"],
    ["Department of Biology, Baylor University, Waco, TX 76798", "Baylor University"],
    ["Biology Department, Abilene Christian University", "Abilene Christian University"],
    [
      "Alkek Center for Metagenomics, Department of Molecular Virology, Baylor College of Medicine, Houston, Texas",
      "Baylor College of Medicine",
    ],
    [
      "College of Medicine, Texas A&M Health Science Center, Bryan, TX",
      "Texas A&M Health Science Center",
    ],
    ["Dept. of Biology, Texas A&M University, College Station, TX", "Texas A&M University"],
    ["Texas A&M, College Station, United States", "Texas A&M"],
    ["Texas A&M University-Corpus Christi", "Texas A&M University-Corpus Christi"],
    // No institution is named, so the line stays whole.
    ["Department of Biology, College Station, TX", "Department of Biology, College Station, TX"],
  ];
  for (const [printed, institution] of cases) assert.equal(namedInstitution(printed), institution);
  assert.equal(namedInstitution(null), "");
});

// "University of Texas, Austin" is a campus only because "University of Texas at Austin" is printed elsewhere.
test("namedInstitution keeps a campus after a comma only when it is a known institution", () => {
  const known = new Set([institutionKey("University of Texas at Austin")]);
  const isKnown = (key: string) => known.has(key);
  assert.equal(
    namedInstitution("University of Texas, Austin, TX", isKnown),
    "University of Texas, Austin",
  );
  assert.equal(
    institutionKey(namedInstitution("University of Texas, Austin, TX", isKnown)),
    institutionKey("University of Texas at Austin"),
  );
  assert.equal(
    namedInstitution("Texas Tech University, Lubbock, TX", isKnown),
    "Texas Tech University",
  );
});
