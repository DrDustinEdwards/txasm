import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { getMeetingImporter, type Actor } from "../app/lib/data-access";
import { institutionReader } from "../app/lib/data-access/people-institutions";
import { openTestData } from "./d1";

// Linking abstract authors to people (migration 0048): the same name at a compatible institution is one person across
// meetings, an initial-only first name is never matched, and an award points at the abstract that won.
// A scenario: the cases run in order on one database, each starting from what the cases before it left, so run the
// file whole (a single case run alone with --test-name-pattern or .only starts from an empty meeting).
let mf: Miniflare;
let env: Env;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;

before(async () => {
  ({ mf, da } = await openTestData());
  env = { DB: await mf.getD1Database("DB") } as unknown as Env;
});

after(() => mf.dispose());

async function meeting(season: "fall" | "spring", year: number) {
  const importer = getMeetingImporter(env);
  const systemUser = await importer.ensureSystemUser();
  const actor: Actor = {
    userId: systemUser,
    grants: [{ role: "admin", editionId: null }],
  } as Actor;
  const edition = await importer.createArchivedEdition(actor, {
    slug: `${season}-${year}`,
    name: `${year} ${season}`,
    season,
    year,
    status: "archived",
    meetingStartsAt: null,
    meetingEndsAt: null,
    venueName: null,
    city: null,
  });
  return { importer, actor, edition };
}

async function abstract(
  m: Awaited<ReturnType<typeof meeting>>,
  title: string,
  names: [string, string][],
  institution: string,
) {
  const created = await m.importer.createAcceptedAbstract(m.actor, {
    editionId: m.edition.id,
    submitterId: m.actor.userId,
    title,
    body: "Text.",
    level: null,
    format: "poster",
    categoryId: null,
    code: null,
  });
  await da.abstracts.update(
    m.actor,
    created.id,
    {},
    {
      affiliations: [{ institution }],
      authors: names.map(([firstName, lastName], i) => ({
        firstName,
        lastName,
        isPresenting: i === 0,
        affiliationOrdinals: [1],
      })),
    },
  );
  return created.id;
}

const personOf = async (abstractId: string) =>
  (
    await mf
      .getD1Database("DB")
      .then((d) =>
        d
          .prepare(
            "SELECT first_name, last_name, person_id FROM author WHERE abstract_id = ? ORDER BY ordinal",
          )
          .bind(abstractId)
          .all<{ first_name: string; last_name: string; person_id: string | null }>(),
      )
  ).results;

test("authors link across meetings by name and institution; initials and conflicts wait", async () => {
  const fall19 = await meeting("fall", 2019);
  const fall20 = await meeting("fall", 2020);
  const a = await abstract(
    fall19,
    "One",
    [
      ["Zed", "Quillfeather"],
      ["Q", "Smith"],
    ],
    "Texas A&M University",
  );
  const b = await abstract(fall20, "Two", [["Zed", "Quillfeather"]], "Texas A&M University");
  const c = await abstract(fall20, "Three", [["Pat", "Qwerty"]], "Rice University");
  const d = await abstract(fall20, "Four", [["Pat", "Qwerty"]], "University of Houston");

  const report = await da.people.linkAuthors(admin);
  assert.equal(report.skipped, 1);
  const [zedA, smith] = await personOf(a);
  const [zedB] = await personOf(b);
  assert.ok(zedA.person_id);
  assert.equal(zedA.person_id, zedB.person_id);
  assert.equal(smith.person_id, null);
  assert.equal((await personOf(c))[0].person_id, null);
  assert.equal((await personOf(d))[0].person_id, null);
  assert.ok(report.suggestions.some((s) => s.names[0] === "Pat Qwerty"));

  const again = await da.people.linkAuthors(admin);
  assert.equal(again.created, 0);
  assert.equal(again.linked, 0);
});

test("an award points at the abstract whose author has the winner's name that year", async () => {
  const award = await da.awards.create(admin, { name: "Sample", slug: "sample", sortOrder: 0 });
  const winner = await da.awardRecipients.create(admin, {
    awardId: award.id,
    year: "2019",
    personName: "Zed Quillfeather",
    institution: "Texas A&M University",
  });
  const none = await da.awardRecipients.create(admin, {
    awardId: award.id,
    year: "1975",
    personName: "Zed Quillfeather",
  });
  const report = await da.people.linkAwardsToAbstracts(admin);
  assert.equal(report.linked, 1);
  const rows = await mf
    .getD1Database("DB")
    .then((db) =>
      db
        .prepare("SELECT id, abstract_id FROM award_recipient")
        .all<{ id: string; abstract_id: string | null }>(),
    );
  const byId = new Map(
    rows.results.map((r: { id: string; abstract_id: string | null }) => [r.id, r.abstract_id]),
  );
  assert.ok(byId.get(winner.id));
  assert.equal(byId.get(none.id), null);
});

test("a person made from a registration, with no institution, does not take a same-named author at an institution", async () => {
  const db = await mf.getD1Database("DB");
  await db
    .prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-nobody', 'Maria Qgarcia', 1, 1)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO person_name (id, person_id, name, normalized, created_at) VALUES ('pn-nobody', 'p-nobody', 'Maria Qgarcia', 'maria qgarcia', 1)",
    )
    .run();
  const m = await meeting("fall", 2022);
  const id = await abstract(m, "Garcia", [["Maria", "Qgarcia"]], "University of Texas at Austin");
  const report = await da.people.linkAuthors(admin);
  assert.equal((await personOf(id))[0].person_id, null);
  assert.equal(report.linked, 0);
  assert.ok(report.suggestions.some((s) => s.names[0] === "Maria Qgarcia"));
});

test("an award for a school year, or one that names its meeting, finds the abstract of that meeting", async () => {
  const spring = await meeting("spring", 2024);
  const fall = await meeting("fall", 2023);
  const springId = await abstract(spring, "Spring", [["Una", "Qwinner"]], "Rice University");
  const fallId = await abstract(fall, "Fall", [["Una", "Qwinner"]], "Rice University");
  const award = await da.awards.create(admin, { name: "Years", slug: "years", sortOrder: 0 });
  const schoolYear = await da.awardRecipients.create(admin, {
    awardId: award.id,
    year: "2023-24",
    personName: "Una Qwinner",
  });
  const named = await da.awardRecipients.create(admin, {
    awardId: award.id,
    year: "2023",
    editionId: fall.edition.id,
    personName: "Una Qwinner",
  });
  await da.people.linkAwardsToAbstracts(admin);
  const db = await mf.getD1Database("DB");
  const linked = async (id: string) =>
    (
      await db
        .prepare("SELECT abstract_id FROM award_recipient WHERE id = ?")
        .bind(id)
        .first<{ abstract_id: string | null }>()
    )?.abstract_id;
  // "2023-24" is the meeting that ends it; a row that names its meeting is matched within that meeting.
  assert.equal(await linked(schoolYear.id), springId);
  assert.equal(await linked(named.id), fallId);
});

// The same person is printed with the department and city one year and without them the next; a different campus
// in the same part of the line is still a different institution.
test("authors link when one line prints the department and city and another does not", async () => {
  const fall21 = await meeting("fall", 2031);
  const fall22 = await meeting("fall", 2032);
  const long = await abstract(
    fall21,
    "Five",
    [
      ["Wren", "Oakhollow"],
      ["Lark", "Fenwater"],
    ],
    "Department of Biology, Baylor University, Waco, TX 76798",
  );
  const short = await abstract(fall22, "Six", [["Wren", "Oakhollow"]], "Baylor University");
  const campus = await abstract(
    fall22,
    "Seven",
    [["Lark", "Fenwater"]],
    "Department of Life Sciences, Texas A&M University-Corpus Christi, Corpus Christi, TX",
  );

  await da.people.linkAuthors(admin);
  const [wrenLong, larkLong] = await personOf(long);
  const [wrenShort] = await personOf(short);
  assert.ok(wrenLong.person_id);
  assert.equal(wrenLong.person_id, wrenShort.person_id);
  assert.equal(larkLong.person_id, null);
  assert.equal((await personOf(campus))[0].person_id, null);
  const person = await env.DB.prepare("SELECT institution FROM person WHERE id = ?")
    .bind(wrenLong.person_id)
    .first<{ institution: string }>();
  assert.equal(person?.institution, "Baylor University");
});

// Someone who moves keeps publishing with the people they worked with: the same name at two schools that do not fit
// is one person when the two share a co-author, and stays apart when they do not.
test("the same name at two schools is one person only when a co-author is printed at both", async () => {
  const fall35 = await meeting("fall", 2035);
  const fall36 = await meeting("fall", 2036);
  const before = await abstract(
    fall35,
    "Eleven",
    [
      ["Juniper", "Ashcombe"],
      ["Rowan", "Thistlewood"],
      ["Linden", "Marchbanks"],
    ],
    "Department of Biology, Baylor University, Waco, TX",
  );
  const moved = await abstract(
    fall36,
    "Twelve",
    [
      ["Juniper", "Ashcombe"],
      ["Rowan", "Thistlewood"],
    ],
    "Rice University",
  );
  // Linden Marchbanks at Rice has no one from the Baylor abstract beside them; an initial beside both ties nothing.
  const alone = await abstract(
    fall36,
    "Thirteen",
    [
      ["Linden", "Marchbanks"],
      ["Q", "Vane"],
    ],
    "Rice University",
  );
  const initialBefore = await abstract(
    fall35,
    "Fourteen",
    [
      ["Hazel", "Quillfeather"],
      ["Q", "Vane"],
    ],
    "Baylor University",
  );
  const initialAfter = await abstract(
    fall36,
    "Fifteen",
    [
      ["Hazel", "Quillfeather"],
      ["Q", "Vane"],
    ],
    "Rice University",
  );

  await da.people.linkAuthors(admin);
  const [juniperBefore, rowanBefore, lindenBefore] = await personOf(before);
  const [juniperMoved, rowanMoved] = await personOf(moved);
  assert.ok(juniperBefore.person_id);
  assert.equal(juniperBefore.person_id, juniperMoved.person_id);
  assert.ok(rowanBefore.person_id);
  assert.equal(rowanBefore.person_id, rowanMoved.person_id);
  assert.notEqual(juniperBefore.person_id, rowanBefore.person_id);
  assert.equal(lindenBefore.person_id, null);
  assert.equal((await personOf(alone))[0].person_id, null);
  assert.equal((await personOf(initialBefore))[0].person_id, null);
  assert.equal((await personOf(initialAfter))[0].person_id, null);
});

test("a school added to a person lets a name printed there find the same person", async () => {
  const fall40 = await meeting("fall", 2040);
  const first = await abstract(
    fall40,
    "Sixteen",
    [
      ["Bramble", "Hollowell"],
      ["Willow", "Fernsby"],
    ],
    "Baylor University",
  );
  await da.people.linkAuthors(admin);
  const [bramble, willow] = await personOf(first);
  assert.ok(bramble.person_id);
  assert.ok(willow.person_id);

  await da.people.addSchool(admin, bramble.person_id, {
    institution: "Rice University",
    fromYear: 2018,
    toYear: 2020,
  });
  await assert.rejects(
    da.people.addSchool(admin, bramble.person_id, {
      institution: "Rice University",
    }),
    /already/,
  );
  await assert.rejects(
    da.people.addSchool(admin, bramble.person_id, {
      institution: "Rice University",
      fromYear: 2021,
      toYear: 2019,
    }),
    /before the first|already/,
  );

  // The same two names turn up at Rice later: Bramble's former school fits, Willow has no school recorded there.
  const fall41 = await meeting("fall", 2041);
  const later = await abstract(fall41, "Seventeen", [["Bramble", "Hollowell"]], "Rice University");
  // Willow, alone at Rice with no co-author tying her to Baylor, has no recorded school there.
  const willowAlone = await abstract(
    fall41,
    "Eighteen",
    [["Willow", "Fernsby"]],
    "Rice University",
  );
  await da.people.linkAuthors(admin);
  assert.equal((await personOf(later))[0].person_id, bramble.person_id);
  assert.equal((await personOf(willowAlone))[0].person_id, null);

  const detail = await da.people.get(admin, bramble.person_id);
  assert.equal(detail.schools.length, 1);
  assert.equal(detail.schools[0].institution, "Rice University");
  await da.people.removeSchool(admin, bramble.person_id, detail.schools[0].id);
  assert.equal((await da.people.get(admin, bramble.person_id)).schools.length, 0);
});

// A line that prints the home city with no comma makes the city look like a campus on every other line; the list
// says the two are one school (migration 0076).
test("a home city printed as a campus reads as the school", async () => {
  const lines = [
    "Texas A&M University College Station",
    "Department of Biology, Texas A&M University, College Station, TX",
    "Department of BioSciences, Rice Universiy, Houston, TX",
  ];
  const read = institutionReader(await da.institutionAliases.all());
  assert.deepEqual(
    lines.map((line) => read(line).printed),
    ["Texas A&M University", "Texas A&M University", "Rice University"],
  );
});

// An abbreviation on the admin's list is the school beside it, alone on the line or after a department.
test("authors link across a school's abbreviation and its full name", async () => {
  const fall33 = await meeting("fall", 2033);
  const fall34 = await meeting("fall", 2034);
  const full = await abstract(
    fall33,
    "Eight",
    [
      ["Sorrel", "Brackenridge"],
      ["Tansy", "Holloway"],
    ],
    "Department of Biology, University of Texas at San Antonio, San Antonio, TX",
  );
  const short = await abstract(fall34, "Nine", [["Sorrel", "Brackenridge"]], "UTSA");
  const afterUnit = await abstract(
    fall34,
    "Ten",
    [["Tansy", "Holloway"]],
    "Department of Microbiology, UTMB, Galveston, TX",
  );

  await da.people.linkAuthors(admin);
  const [sorrelFull, tansyFull] = await personOf(full);
  const [sorrelShort] = await personOf(short);
  assert.ok(sorrelFull.person_id);
  assert.equal(sorrelFull.person_id, sorrelShort.person_id);
  // UTMB is a different school from UTSA, so the same name there is left for a person to look at.
  assert.equal(tansyFull.person_id, null);
  assert.equal((await personOf(afterUnit))[0].person_id, null);
  const person = await env.DB.prepare("SELECT institution FROM person WHERE id = ?")
    .bind(sorrelFull.person_id)
    .first<{ institution: string }>();
  assert.equal(person?.institution, "University of Texas at San Antonio");

  // The list is the admin's: a new spelling is added once, and never for a name that is itself another spelling.
  const added = await da.institutionAliases.create(admin, {
    alias: "  Example  Tech ",
    name: "Example Institute of Technology",
  });
  assert.equal(added.alias, "Example Tech");
  await assert.rejects(
    da.institutionAliases.create(admin, { alias: "example-tech", name: "Elsewhere University" }),
    /already listed/,
  );
  await assert.rejects(
    da.institutionAliases.create(admin, { alias: "ETU", name: "Example Tech" }),
    /itself listed/,
  );
  await assert.rejects(
    da.institutionAliases.create(admin, { alias: "Rice University", name: "The Rice University" }),
    /same name/,
  );
  await da.institutionAliases.remove(admin, added.id);
  const left = await da.institutionAliases.list(admin);
  assert.ok(!left.some((a) => a.alias === "Example Tech"));
  assert.ok(left.some((a) => a.alias === "UTSA"));
});

test("a school made current again ends the one before it, though that one was already listed with older years", async () => {
  const d1 = await mf.getD1Database("DB");
  await d1
    .prepare(
      "INSERT INTO person (id, display_name, institution, created_at, updated_at) VALUES ('p-move', 'Mo Ver', 'Old College', 1, 1)",
    )
    .run();
  await da.people.addSchool(admin, "p-move", {
    institution: "Old College",
    fromYear: 2001,
    toYear: 2004,
  });
  await da.people.addSchool(admin, "p-move", {
    institution: "New College",
    fromYear: 2020,
    current: true,
  });
  const row = await d1
    .prepare(
      "SELECT to_year AS t FROM person_institution WHERE person_id = 'p-move' AND institution = 'Old College'",
    )
    .first<{ t: number }>();
  assert.equal(row?.t, 2020);
});
