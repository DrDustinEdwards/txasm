import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { acceptedAbstract, archivedMeeting } from "./meeting-fixtures";
import { ForbiddenError, NotFoundError, ValidationError } from "../app/lib/data-access/core";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../app/db/schema";
import { profileSlugs } from "../app/lib/data-access/people-profiles";
import { openTestData } from "./d1";

// Public profile pages (migration 0066): who has one is the profile_roles setting; the slug is made from the name once,
// de-duplicated, and never changes; hidden or no-longer-listed people have no page; links follow merges.
let mf: Miniflare;
let env: Env;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const nobody: Actor = { userId: "u-x", grants: [] } as Actor;

before(async () => {
  ({ mf, da } = await openTestData());
  env = { DB: await mf.getD1Database("DB") } as unknown as Env;
});

after(() => mf.dispose());

const officer = (name: string, role = "Treasurer") =>
  da.branchOfficers.create(admin, {
    section: "past",
    role,
    name,
    affiliation: "Rice University",
    termStart: 2020,
    termEnd: 2022,
  });
const personNamed = async (name: string) => (await da.people.list(admin, name))[0];

const meeting = (slug: string, year: number) =>
  archivedMeeting(env, slug, year, Date.UTC(year, 3, 1));

test("an officer gets a page whose slug comes from the name, de-duplicated, and it never changes", async () => {
  await officer("Ada Quillfeather");
  await officer("Ada Quillfeather", "Councilor");
  await officer("Bo Rivera");
  // Two people whose names read alike on the page (the matcher keeps "Bo-Rivera" apart): the second slug takes -2.
  await da.branchOfficers.create(admin, {
    section: "past",
    role: "Secretary",
    name: "Bo-Rivera",
    affiliation: "Baylor University",
  });
  await da.people.linkOfficersAndAwardees(admin);
  const links = await da.people.profileLinks();
  // The migrations carry the real officers, so the set holds more than these.
  const slugs = new Set(links.values());
  for (const slug of ["ada-quillfeather", "bo-rivera", "bo-rivera-2"])
    assert.ok(slugs.has(slug), slug);
  const ada = await personNamed("Ada Quillfeather");
  await da.people.update(admin, ada.id, { displayName: "Ada Quill-Feather" });
  await da.people.assignProfileSlugs(admin);
  assert.equal((await da.people.get(admin, ada.id)).person.slug, "ada-quillfeather");
  const page = await da.people.getProfile("ada-quillfeather");
  assert.equal(page.person.displayName, "Ada Quill-Feather");
  assert.equal(page.officers.length, 2);
});

test("only an admin assigns addresses; a hidden or unlisted person has no page", async () => {
  await assert.rejects(da.people.assignProfileSlugs(nobody), ForbiddenError);
  const ada = await personNamed("Ada Quill-Feather");
  await da.people.update(admin, ada.id, { hidden: true });
  await assert.rejects(da.people.getProfile("ada-quillfeather"), NotFoundError);
  assert.equal((await da.people.profileLinks()).has(ada.id), false);
  await da.people.update(admin, ada.id, { hidden: false });
  assert.ok(await da.people.getProfile("ada-quillfeather"));
  // The setting, not code, decides: with officers off, the page is gone though the slug stays.
  await da.settings.update(admin, { profileRoles: ["faculty"] });
  await assert.rejects(da.people.getProfile("ada-quillfeather"), NotFoundError);
  assert.equal((await da.people.get(admin, ada.id)).person.slug, "ada-quillfeather");
  await da.settings.update(admin, { profileRoles: ["officer", "faculty"] });
  assert.ok(await da.people.getProfile("ada-quillfeather"));
  await assert.rejects(da.settings.update(admin, { profileRoles: ["everyone"] }), ValidationError);
  await assert.rejects(da.settings.update(admin, { activeMonths: 0 }), ValidationError);
  assert.equal((await da.settings.update(admin, { activeMonths: 12 })).activeMonths, 12);
});

test("faculty are the presenting authors of faculty-level abstracts, not their student co-authors", async () => {
  const m = await meeting("spring-2030", 2030);
  await acceptedAbstract(
    da,
    m,
    "Talk One",
    [
      ["Cy", "Dunmore"],
      ["Di", "Student"],
    ],
    "faculty",
  );
  await acceptedAbstract(da, m, "Student Poster", [["Ed", "Gradston"]], "graduate");
  await da.people.linkAuthors(admin);
  const slugs = new Set((await da.people.profileLinks()).values());
  assert.ok(slugs.has("cy-dunmore"));
  assert.ok(!slugs.has("di-student") && !slugs.has("ed-gradston"));
  const page = await da.people.getProfile("cy-dunmore");
  assert.equal(page.abstracts.length, 1);
  assert.equal(page.abstracts[0].title, "Talk One");
});

test("award recipients and mentors get pages; the student's name links on the mentor's page; reviewers are not listed", async () => {
  await da.settings.update(admin, {
    profileRoles: ["officer", "award_recipient", "award_mentor", "faculty", "organizer", "speaker"],
  });
  const award = await da.awards.create(admin, {
    name: "Sample Award",
    slug: "sample",
    sortOrder: 0,
    forStudents: false,
  });
  await da.awardRecipients.create(admin, {
    awardId: award.id,
    year: "2031",
    personName: "Fay Winner",
    institution: "UT Austin",
    mentor: "Gus Mentor",
  });
  const m = await meeting("spring-2031", 2031);
  // A mentor has no printed institution, so matching leaves the name for an admin; here the admin's link is made directly.
  await da.people.linkOfficersAndAwardees(admin);
  const db = await mf.getD1Database("DB");
  await db
    .prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-gus', 'Gus Mentor', 0, 0)",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES ('pe-gus', 'p-gus', 'gus@example.org', 'record', 1, 0)",
    )
    .run();
  await db
    .prepare("UPDATE award_recipient SET mentor_person_id = 'p-gus' WHERE mentor = 'Gus Mentor'")
    .run();
  // Service rows link to a person by address; a reviewer's stays off the public page.
  for (const role of ["reviewer", "speaker"] as const) {
    await da.meetingRoles.create(admin, m.edition.id, {
      role,
      name: "Gus Mentor",
      email: "gus@example.org",
    });
  }
  await da.people.assignProfileSlugs(admin);
  // The name may already be a person the matcher made, in which case this one takes -2.
  const slug = (await da.people.get(admin, "p-gus")).person.slug as string;
  assert.match(slug, /^gus-mentor(-2)?$/);
  const mentorPage = await da.people.getProfile(slug);
  assert.equal(mentorPage.mentored[0].student, "Fay Winner");
  assert.equal(mentorPage.mentored[0].studentProfile, "fay-winner");
  assert.deepEqual(
    mentorPage.roles.map((r) => r.role),
    ["speaker"],
  );
  const years = (await da.awards.getBySlug("sample")).years;
  assert.equal(years[0].categories[0].recipients[0].profile, "fay-winner");
  assert.equal(years[0].categories[0].recipients[0].mentorProfile, slug);
});

test("winners of a student award get no page; their mentor still does", async () => {
  const award = (await da.awards.getBySlug("sample")).award;
  await da.awards.update(admin, award.id, { forStudents: true });
  await da.people.assignProfileSlugs(admin);
  await assert.rejects(da.people.getProfile("fay-winner"), NotFoundError);
  assert.ok(!new Set((await da.people.profileLinks()).values()).has("fay-winner"));
  const mentor = (await da.people.get(admin, "p-gus")).person.slug as string;
  assert.ok(await da.people.getProfile(mentor));
  await da.awards.update(admin, award.id, { forStudents: false });
  assert.ok(await da.people.getProfile("fay-winner"));
});

test("a merged person's links point at the page of the person they were merged into", async () => {
  await da.branchOfficers.create(admin, {
    section: "past",
    role: "Chair",
    name: "Hal Twin",
    affiliation: "Rice University",
  });
  await da.branchOfficers.create(admin, {
    section: "past",
    role: "Chair",
    name: "Hal Twyn",
    affiliation: "Rice University",
  });
  await da.people.linkOfficersAndAwardees(admin);
  const [a, b] = [await personNamed("Hal Twin"), await personNamed("Hal Twyn")];
  await da.people.merge(admin, a.id, b.id);
  const links = await da.people.profileLinks();
  assert.equal(links.get(b.id), links.get(a.id));
  assert.ok(links.get(a.id));
});

test("a person shows and hides their own page by their address; one with no record cannot", async () => {
  await assert.rejects(
    da.people.setOwnPageHidden({ email: "nobody@example.org" }, true),
    NotFoundError,
  );
  const ada = await personNamed("Ada Quill-Feather");
  const db = await mf.getD1Database("DB");
  await db
    .prepare(
      "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES ('pe-ada', ?, 'ada.q@example.org', 'account', 1, 0)",
    )
    .bind(ada.id)
    .run();
  const me = { email: "ada.q@example.org" };
  assert.equal((await da.people.ownPage(me))?.slug, "ada-quillfeather");
  await da.people.setOwnPageHidden(me, true);
  assert.deepEqual(
    [
      (await da.people.ownPage(me))?.hidden,
      (await da.people.ownPage(me))?.slug,
      (await da.people.ownPage(me))?.qualifies,
    ],
    [true, null, true],
  );
  await assert.rejects(da.people.getProfile("ada-quillfeather"), NotFoundError);
  await da.people.setOwnPageHidden(me, false);
  assert.ok(await da.people.getProfile("ada-quillfeather"));
  assert.equal(
    (await da.people.listProfiles()).some((p) => p.slug === "ada-quillfeather"),
    true,
  );
});

test("a profile carries each office and its term, never the phone, email or place on the officer row", async () => {
  await da.settings.update(admin, { profileRoles: ["officer"] });
  await da.branchOfficers.create(admin, {
    section: "board",
    role: "Advisor",
    name: "Gil Qprivate",
    affiliation: "Rice University",
    phone: "555-0100",
    email: "gil@example.org",
    location: "Houston",
    termStart: 2019,
    termEnd: 2021,
  });
  await da.people.linkOfficersAndAwardees(admin);
  const page = await da.people.getProfile("gil-qprivate");
  assert.equal(page.officers.length, 1);
  assert.deepEqual(Object.keys(page.officers[0]).sort(), [
    "id",
    "role",
    "term",
    "termEnd",
    "termStart",
  ]);
});

test("callers that ask for the profile links together share one read, and a later read sees a change", async () => {
  const db = drizzle(env.DB, { schema });
  const twin = drizzle(env.DB, { schema });
  // Two lookups in flight at once, through two handles on one database (two loaders of one page): one read.
  const first = profileSlugs(db);
  assert.equal(profileSlugs(twin), first);
  const before = await first;
  await officer("Cyd Pennywhistle");
  await da.people.linkOfficersAndAwardees(admin);
  await da.people.assignProfileSlugs(admin);
  // Settled reads are not kept: the next ask reads the tables again and finds the new page.
  const again = profileSlugs(db);
  assert.notEqual(again, first);
  const after = await again;
  assert.ok(!new Set(before.values()).has("cyd-pennywhistle"));
  assert.ok(new Set(after.values()).has("cyd-pennywhistle"));
});
