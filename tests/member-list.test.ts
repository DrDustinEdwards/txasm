import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { ForbiddenError } from "../app/lib/data-access/core";
import {
  holderOfEmail,
  personIdForEmail,
  provedAddressesOf,
} from "../app/lib/data-access/people-find";
import { getDb } from "../app/db/index.server";
import { readMemberListCsv, repairMojibake, stagingSql, undoSql } from "../scripts/member-list-sql";
import { openTestData } from "./d1";

// The branch's membership list (membership rows of kind "list"): staged with the SQL scripts/member-list-sql.ts writes, then loaded. A
// line joins the person its address is on file for, then the person whose name and school fit; a name on file at another
// school waits for the review page; a name nobody has is a new person. Every loaded line is a membership for a year from
// the day the list was received, and its address is filed as an imported contact that signs nobody in. All invented.
let mf: Miniflare;
let env: Env;
let d1: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const nobody: Actor = { userId: "u-x", grants: [] } as Actor;
// 2026-12-10 at midnight in Central, and a year later.
const RECEIVED = Date.UTC(2026, 11, 10, 6);
const YEAR_LATER = Date.UTC(2027, 11, 10, 6);

const CSV = `Email,First,Last,Membership,Affiliation
ada.old@example.org,Adah,Quill,Faculty / Industry employee ($130 USD),
bo@example.org,Bo,Rivera,Student,"Department of Biology, Baylor University, Waco, TX"
cy@example.org,Cy,Dunmore,Full Membership,University of North Texas
di@example.org, Di , Eastwood ,Presenting Student ($45 USD),
ed@example.org,Ed,Fairly,Student,Texas State University
flo1@example.org,Flo,Green,Student,Texas State University
FLO2@Example.org,Flo,Green,Full Membership,Texas State University
`;

async function person(id: string, name: string, institution: string | null, email?: string) {
  await d1.batch([
    d1
      .prepare(
        "INSERT INTO person (id, display_name, institution, created_at, updated_at) VALUES (?, ?, ?, 1, 1)",
      )
      .bind(id, name, institution),
    d1
      .prepare(
        "INSERT INTO person_name (id, person_id, name, normalized, created_at) VALUES (?, ?, ?, lower(?), 1)",
      )
      .bind(`n-${id}`, id, name, name),
    ...(email
      ? [
          d1
            .prepare(
              "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES (?, ?, ?, 'record', 0, 1)",
            )
            .bind(`e-${id}`, id, email),
        ]
      : []),
  ]);
}

async function run(sql: string) {
  const body = sql
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n");
  for (const statement of body.split(/;\n/))
    if (statement.trim()) await d1.prepare(statement).run();
}

const count = async (sql: string) =>
  (await d1.prepare(sql).first<{ n: number }>())?.n ?? Number.NaN;

const personOf = async (email: string) =>
  (
    await d1
      .prepare("SELECT person_id FROM membership WHERE email = ?")
      .bind(email)
      .first<{ person_id: string | null }>()
  )?.person_id ?? null;

before(async () => {
  ({ mf, da } = await openTestData());
  d1 = await mf.getD1Database("DB");
  env = { DB: d1 } as unknown as Env;
  await person("p-ada", "Ada Quill", "Rice University", "ada.old@example.org");
  await person("p-bo", "Bo Rivera", "Baylor University");
  await person("p-cy", "Cy Dunmore", "Rice University");
  await run(stagingSql(readMemberListCsv(CSV), "2026-12-10"));
});

after(() => mf.dispose());

test("the script reads the list's columns in any order and refuses a line with no address", () => {
  const lines = readMemberListCsv(CSV);
  assert.equal(lines.length, 7);
  assert.deepEqual(lines[3], {
    given: "Di",
    family: "Eastwood",
    email: "di@example.org",
    category: "Presenting Student ($45 USD)",
    affiliation: null,
  });
  assert.equal(lines[6].email, "flo2@example.org");
  assert.throws(
    () => readMemberListCsv("First,Last,Email,Membership,Affiliation\nNo,Address,,Student,\n"),
    /Row 2/,
  );
  assert.throws(
    () => readMemberListCsv("First,Last,Email\nA,B,a@example.org\n"),
    /membership column/,
  );
});

test("a preview counts what a load would do and writes nothing", async () => {
  await assert.rejects(da.memberList.loadMemberList(nobody, { dryRun: true }), ForbiddenError);
  const people = await count("SELECT count(*) AS n FROM person");
  const preview = await da.memberList.loadMemberList(admin, { dryRun: true });
  assert.deepEqual(preview, {
    byEmail: 1,
    byNameAndSchool: 1,
    newPeople: 3,
    newPeopleLines: 4,
    toReview: 1,
    reviewNames: 1,
    memberships: 6,
    addressesAdded: 5,
  });
  assert.equal(await count("SELECT count(*) AS n FROM person"), people);
  assert.equal(
    await count(
      "SELECT count(*) AS n FROM membership WHERE kind = 'list' AND person_id IS NOT NULL",
    ),
    0,
  );
  assert.deepEqual(await da.memberList.memberListSummary(admin), {
    staged: 7,
    loaded: 0,
    waiting: 7,
  });
});

test("a load joins by email, then by name and school, sends a name at another school to review, and makes new people", async () => {
  const report = await da.memberList.loadMemberList(admin);
  assert.equal(report.memberships, 6);
  assert.equal(report.addressesAdded, 5);
  // (a) the address on file decides, though the list spells the name another way.
  assert.equal(await personOf("ada.old@example.org"), "p-ada");
  // (b) the same name, and the school the line prints is the one on file.
  assert.equal(await personOf("bo@example.org"), "p-bo");
  // (c) the same name at another school waits, and is listed to review.
  assert.equal(await personOf("cy@example.org"), null);
  const { members } = await da.people.listToReview(admin);
  assert.deepEqual(
    members.suggestions.map((s) => [s.names, s.reason]),
    [[["Cy Dunmore"], "different institutions"]],
  );
  // (d) a name nobody has is a new person, with no school when the list gives none; two lines of one new name at one
  // school are one person with both addresses.
  const di = await personOf("di@example.org");
  assert.ok(di && di !== "p-cy");
  const diPerson = await d1
    .prepare("SELECT display_name, institution FROM person WHERE id = ?")
    .bind(di)
    .first<{ display_name: string; institution: string | null }>();
  assert.deepEqual(diPerson, { display_name: "Di Eastwood", institution: null });
  assert.equal(await personOf("flo1@example.org"), await personOf("flo2@example.org"));
  assert.equal(
    await count(
      "SELECT count(*) AS n FROM membership WHERE kind = 'list' AND person_created = 1 AND email_added = 1",
    ),
    4,
  );
});

test("a loaded line is a membership from the day the list came for a year, with the list's category", async () => {
  const members = await da.memberships.list(admin, {}, Date.UTC(2027, 0, 15));
  const bo = members.find((m) => m.personId === "p-bo");
  assert.equal(bo?.kind, "list");
  assert.equal(bo?.category, "Student");
  assert.equal(bo?.meeting, null);
  assert.equal(bo?.startsAt.getTime(), RECEIVED);
  assert.equal(bo?.endsAt.getTime(), YEAR_LATER);
  // The list's address, not the one on file, is the one the Members page shows for a line.
  assert.equal(members.find((m) => m.personId === "p-ada")?.email, "ada.old@example.org");
  assert.equal(members.length, 5);
  assert.equal(
    (await da.memberships.list(admin, { lapsed: true }, Date.UTC(2028, 0, 1))).length,
    5,
  );

  const detail = await da.people.get(admin, "p-bo");
  assert.equal(detail.membership?.kind, "list");
  assert.equal(detail.membership?.category, "Student");

  // A later dues payment adds its own row and, ending later, is the one shown; the list's row stays.
  await d1
    .prepare(
      "INSERT INTO membership (id, person_id, kind, starts_at, ends_at, created_at) VALUES ('dues-bo', 'p-bo', 'dues', ?, ?, 1)",
    )
    .bind(Date.UTC(2027, 5, 1), Date.UTC(2028, 5, 1))
    .run();
  const later = (await da.memberships.list(admin, {}, Date.UTC(2027, 6, 1))).find(
    (m) => m.personId === "p-bo",
  );
  assert.equal(later?.kind, "dues");
  assert.equal(later?.category, null);
  assert.equal((await da.people.get(admin, "p-bo")).membership?.kind, "dues");
  assert.equal(
    await count("SELECT count(*) AS n FROM membership WHERE kind = 'list' AND person_id = 'p-bo'"),
    1,
  );
});

test("an address the list added is an unverified imported contact, and it signs nobody in", async () => {
  const row = await d1
    .prepare("SELECT person_id, source, verified FROM person_email WHERE email = 'bo@example.org'")
    .first<{ person_id: string; source: string; verified: number }>();
  assert.deepEqual(row, { person_id: "p-bo", source: "imported", verified: 0 });
  const db = getDb(env);
  assert.equal(await personIdForEmail(db, "bo@example.org"), null);
  assert.deepEqual(await provedAddressesOf(db, "bo@example.org"), ["bo@example.org"]);
  assert.equal((await holderOfEmail(db, "bo@example.org"))?.proved, false);
});

test("loading again, or staging the same list again, adds nothing", async () => {
  const before = await Promise.all([
    count("SELECT count(*) AS n FROM person"),
    count("SELECT count(*) AS n FROM person_email"),
    count("SELECT count(*) AS n FROM membership WHERE kind = 'list'"),
  ]);
  await run(stagingSql(readMemberListCsv(CSV), "2026-12-10"));
  assert.deepEqual(await da.memberList.loadMemberList(admin), {
    byEmail: 0,
    byNameAndSchool: 0,
    newPeople: 0,
    newPeopleLines: 0,
    toReview: 1,
    reviewNames: 1,
    memberships: 0,
    addressesAdded: 0,
  });
  assert.deepEqual(
    await Promise.all([
      count("SELECT count(*) AS n FROM person"),
      count("SELECT count(*) AS n FROM person_email"),
      count("SELECT count(*) AS n FROM membership WHERE kind = 'list'"),
    ]),
    before,
  );
});

test("the review page's answer makes a name at another school a new person with its membership", async () => {
  await assert.rejects(da.memberList.addMemberListPeople(nobody, "Cy Dunmore"), ForbiddenError);
  await assert.rejects(da.memberList.addMemberListPeople(admin, "Nobody Here"), /No waiting line/);
  assert.equal(await da.memberList.addMemberListPeople(admin, "Cy Dunmore"), 1);
  const cy = await personOf("cy@example.org");
  assert.ok(cy && cy !== "p-cy");
  assert.equal(
    (await d1.prepare("SELECT institution FROM person WHERE id = ?").bind(cy).first())?.institution,
    "University of North Texas",
  );
  assert.equal((await holderOfEmail(getDb(env), "cy@example.org"))?.personId, cy);
  assert.deepEqual((await da.people.listToReview(admin)).members.suggestions, []);
  assert.equal((await da.memberList.memberListSummary(admin)).waiting, 0);
});

test("a member line with no school joins by its address's school; one at another school can be said to be the person", async () => {
  await person("p-gil", "Gil Hartwell", "University of Texas at Arlington");
  await person(
    "p-ivy",
    "Ivy Kestrel",
    "Department of Biology, Texas A&M University, College Station, TX",
  );
  await person("p-jo", "Jo Lindqvist", "University of North Texas, Denton, United States");
  const csv = `Email,First,Last,Membership,Affiliation
gil@example.org,Gil,Hartwell,Full Membership,The University of Texas at Dallas
ivy@tamu.edu,Ivy,Kestrel,Student,
jo@example.org,Jo,Lindqvist,Student,University of North Texas
`;
  await run(stagingSql(readMemberListCsv(csv), "2026-12-10"));
  await da.memberList.loadMemberList(admin);
  assert.equal(await personOf("ivy@tamu.edu"), "p-ivy");
  assert.equal(await personOf("jo@example.org"), "p-jo");
  assert.equal(await personOf("gil@example.org"), null);

  const onFile = await da.memberList.peopleNamed(admin, ["Gil Hartwell"]);
  assert.deepEqual(onFile.get("gil hartwell"), [
    { id: "p-gil", name: "Gil Hartwell", institution: "University of Texas at Arlington" },
  ]);
  await assert.rejects(
    da.memberList.linkMemberListPeople(nobody, "Gil Hartwell", "p-gil"),
    ForbiddenError,
  );
  await assert.rejects(
    da.memberList.linkMemberListPeople(admin, "Gil Hartwell", "p-ivy"),
    /not on file under this name/,
  );
  assert.equal(await da.memberList.linkMemberListPeople(admin, "Gil Hartwell", "p-gil"), 1);
  assert.equal(await personOf("gil@example.org"), "p-gil");
  const filed = await d1
    .prepare("SELECT person_id FROM person_email WHERE email = 'gil@example.org'")
    .first<{ person_id: string }>();
  assert.equal(filed?.person_id, "p-gil");
  assert.deepEqual((await da.people.listToReview(admin)).members.suggestions, []);
});

test("a name on file with a middle initial can be said to be the person, and a wrong join is taken off again", async () => {
  await person("p-kit", "Kit R Ashby", "University of Houston – Clear Lake");
  // Another Kit Ashby, at another school, sends the line to review.
  await person("p-kit2", "Kit Ashby", "Texas Tech University");
  await person("p-lu", "Lu Brandt", "Rice University", "lu@example.org");
  const csv = `Email,First,Last,Membership,Affiliation
kit@example.org,Kit,Ashby,Full Membership,Baylor College of Medicine
`;
  await run(stagingSql(readMemberListCsv(csv), "2026-12-11"));
  await da.memberList.loadMemberList(admin);
  assert.equal(await personOf("kit@example.org"), null);

  // The review page offers the person whose name differs by a middle initial, and the join takes it.
  const onFile = await da.memberList.peopleNamed(admin, ["Kit Ashby"]);
  assert.deepEqual(
    onFile.get("kit ashby")?.map((p) => p.id),
    ["p-kit", "p-kit2"],
  );
  await assert.rejects(
    da.memberList.linkMemberListPeople(admin, "Kit Ashby", "p-lu"),
    /not on file under this name/,
  );
  assert.equal(await da.memberList.linkMemberListPeople(admin, "Kit Ashby", "p-kit"), 1);
  assert.equal(await personOf("kit@example.org"), "p-kit");
  assert.equal(
    await count(
      "SELECT count(*) AS n FROM person_name WHERE person_id = 'p-kit' AND normalized = 'kit ashby'",
    ),
    1,
  );

  // Taking the line off sends it back to review and takes off the address the join filed.
  const [line] = await da.memberList.linesOf(admin, "p-kit");
  assert.equal(line.givenName, "Kit");
  await assert.rejects(da.memberList.unlinkMemberListLine(nobody, line.id), ForbiddenError);
  const waiting = (await da.memberList.memberListSummary(admin)).waiting;
  await da.memberList.unlinkMemberListLine(admin, line.id);
  assert.equal(await personOf("kit@example.org"), null);
  assert.equal(
    await count("SELECT count(*) AS n FROM person_email WHERE email = 'kit@example.org'"),
    0,
  );
  assert.deepEqual(await da.memberList.linesOf(admin, "p-kit"), []);
  assert.equal(
    await count(
      "SELECT count(*) AS n FROM person_name WHERE person_id = 'p-kit' AND normalized = 'kit ashby'",
    ),
    0,
  );
  assert.deepEqual(
    (await da.memberList.peopleNamed(admin, ["Kit Ashby"])).get("kit ashby")?.length,
    2,
  );
  assert.equal((await da.memberList.memberListSummary(admin)).waiting, waiting + 1);
  await assert.rejects(da.memberList.unlinkMemberListLine(admin, line.id), /not joined/);

  // A line that made its person, or joined by an address already on file, is not taken off.
  const made = (await da.memberList.linesOf(admin, (await personOf("di@example.org")) ?? "")).at(0);
  assert.ok(made);
  await assert.rejects(da.memberList.unlinkMemberListLine(admin, made.id), /made this person/);
  await run(
    stagingSql(
      readMemberListCsv(
        "Email,First,Last,Membership,Affiliation\nlu@example.org,Lu,Brandt,Student,\n",
      ),
      "2026-12-12",
    ),
  );
  await da.memberList.loadMemberList(admin);
  const [lu] = await da.memberList.linesOf(admin, "p-lu");
  await assert.rejects(da.memberList.unlinkMemberListLine(admin, lu.id), /apart from the list/);

  await da.memberList.addMemberListPeople(admin, "Kit Ashby");
  assert.equal((await da.memberList.memberListSummary(admin)).waiting, waiting);
});

test("a bounced address is filed on its member and stays marked", async () => {
  await da.undeliverable.mark("gus@example.org", "hard_bounce");
  await run(
    stagingSql(
      readMemberListCsv(
        "First,Last,Email,Membership,Affiliation\nGus,Holloway,gus@example.org,Student,\n",
      ),
      "2027-01-05",
    ),
  );
  const report = await da.memberList.loadMemberList(admin);
  assert.equal(report.memberships, 1);
  assert.equal(report.addressesAdded, 1);
  assert.ok(await personOf("gus@example.org"));
  assert.ok(await holderOfEmail(getDb(env), "gus@example.org"));
  assert.equal((await da.undeliverable.among(["gus@example.org"])).size, 1);
});

test("the undo removes what the load of that list made and nothing else", async () => {
  await run(undoSql("2026-12-10"));
  assert.equal(
    await count(
      "SELECT count(*) AS n FROM membership WHERE kind = 'list' AND batch = '2026-12-10'",
    ),
    0,
  );
  assert.equal(
    await count(
      "SELECT count(*) AS n FROM person_email WHERE email IN ('bo@example.org', 'di@example.org', 'cy@example.org', 'flo1@example.org', 'flo2@example.org', 'ed@example.org')",
    ),
    0,
  );
  // The people on file before, and their own address, stay; the people the load made are gone.
  assert.equal(
    await count("SELECT count(*) AS n FROM person WHERE id IN ('p-ada', 'p-bo', 'p-cy')"),
    3,
  );
  assert.equal(
    await count("SELECT count(*) AS n FROM person_email WHERE email = 'ada.old@example.org'"),
    1,
  );
  assert.equal(
    await count(
      "SELECT count(*) AS n FROM person WHERE display_name IN ('Di Eastwood', 'Ed Fairly', 'Flo Green')",
    ),
    0,
  );
  // The other list's line and its person are untouched.
  assert.ok(await personOf("gus@example.org"));
});

test("a cell garbled by a Windows-1252 round trip is put back, and nothing else changes", () => {
  assert.equal(repairMojibake("LabontÃ©"), "Labonté");
  assert.equal(repairMojibake("NÃºÃ±ez"), "Núñez");
  assert.equal(repairMojibake("Texas Womanâ€™s University"), "Texas Woman’s University");
  for (const plain of ["Labonté", "Núñez", "Texas Woman's University", "Ã alone", "São Paulo"]) {
    assert.equal(repairMojibake(plain), plain);
  }
  const [line] = readMemberListCsv(
    "First,Last,Email,Membership,Affiliation\nMaxine,CaÃ±elas,m@example.com,Student,Texas Womanâ€™s University\n",
  );
  assert.equal(line?.family, "Cañelas");
  assert.equal(line?.affiliation, "Texas Woman’s University");
});

test("two waiting lines of one name are joined one at a time", async () => {
  await person("p-ode", "Ode Marsh", "Texas Tech University");
  const csv = `Email,First,Last,Membership,Affiliation
ode1@example.org,Ode,Marsh,Student,Rice University
ode2@example.org,Ode,Marsh,Student,Baylor University
`;
  await run(stagingSql(readMemberListCsv(csv), "2026-12-12"));
  await da.memberList.loadMemberList(admin);
  await assert.rejects(da.memberList.waitingNamed(nobody, ["Ode Marsh"]), ForbiddenError);
  const lines = (await da.memberList.waitingNamed(admin, ["Ode Marsh"])).get("ode marsh") ?? [];
  assert.deepEqual(lines.map((l) => l.email).sort(), ["ode1@example.org", "ode2@example.org"]);
  const one = lines.find((l) => l.email === "ode1@example.org")?.id;
  assert.equal(await da.memberList.linkMemberListPeople(admin, "Ode Marsh", "p-ode", one), 1);
  assert.equal(await personOf("ode1@example.org"), "p-ode");
  assert.equal(await personOf("ode2@example.org"), null);
  // A line that is gone, or a form with none, joins nobody.
  await assert.rejects(
    da.memberList.linkMemberListPeople(admin, "Ode Marsh", "p-ode", ""),
    /No waiting line/,
  );
});
