import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  ForbiddenError,
  ValidationError,
  can,
  getActor,
  isAdmin,
  isOfficer,
  runsRegistrations,
} from "../app/lib/data-access";
import { openTestData } from "./d1";

// Officer access: an admin gives a current officer's account some areas of the admin area. Those areas open their
// pages and no others, an officer cannot change the list, and the access ends with the officer's line.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const env = { DB: undefined as unknown, ADMIN_EMAIL: "admin@example.com" } as unknown as Env;
let treasurerLine: string;
let pastLine: string;

const actorOf = (id: string, email: string) => getActor(env, { id, email });

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  (env as unknown as { DB: unknown }).DB = db;
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 1, 1), ('u-tre', 'tre@school.test', 1, 1), ('u-old', 'old@school.test', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-a', 'spring-2027', 'Sample meeting', 'spring', 2027, 'review', 1, 1)",
    ),
  ]);
  const line = (section: "officer" | "past", name: string) =>
    da.branchOfficers.create(admin, { section, role: "Treasurer", name, sortOrder: 1 });
  treasurerLine = (await line("officer", "Tre Asurer")).id;
  pastLine = (await line("past", "Old Hand")).id;
});
after(() => mf.dispose());

test("only an admin gives access, to a current officer with an account and at least one area", async () => {
  const visitor = await actorOf("u-tre", "tre@school.test");
  const give = { email: "tre@school.test", areas: ["registrations"] };
  await assert.rejects(da.officerAccess.set(visitor, treasurerLine, give), ForbiddenError);
  await assert.rejects(da.officerAccess.list(visitor), ForbiddenError);
  await assert.rejects(
    da.officerAccess.set(admin, pastLine, { email: "old@school.test", areas: ["awards"] }),
    ValidationError,
  );
  await assert.rejects(
    da.officerAccess.set(admin, treasurerLine, { email: "nobody@school.test", areas: ["awards"] }),
    ValidationError,
  );
  await assert.rejects(
    da.officerAccess.set(admin, treasurerLine, { email: "tre@school.test", areas: ["settings"] }),
    ValidationError,
  );
});

test("an officer opens the areas ticked for them and nothing else", async () => {
  await da.officerAccess.set(admin, treasurerLine, {
    email: "Tre@School.test",
    areas: ["registrations", "people", "not-an-area"],
  });
  assert.deepEqual((await da.officerAccess.list(admin)).get(treasurerLine), {
    email: "tre@school.test",
    areas: ["registrations", "people"],
  });
  const officer = await actorOf("u-tre", "tre@school.test");
  assert.equal(isAdmin(officer), false);
  assert.equal(isOfficer(officer), true);
  assert.equal(can(officer, "registrations"), true);
  assert.equal(can(officer, "awards"), false);
  assert.equal(runsRegistrations(officer, "ed-a"), true);

  // Their areas' pages open: the meeting list, a meeting's fees and registrations, the people list.
  assert.equal((await da.editions.list(officer)).length, 1);
  assert.equal((await da.editions.getById(officer, "ed-a")).id, "ed-a");
  assert.deepEqual(await da.registrationCategories.listForEdition(officer, "ed-a"), []);
  assert.ok(Array.isArray(await da.people.list(officer)));

  // The meetings' names, for a document or an award, come with either of those areas, and nothing more of a meeting.
  const content = { userId: "u-content", grants: [], areas: ["content"] } as never;
  assert.deepEqual(Object.keys((await da.editions.names(content))[0]!), ["id", "name"]);
  await assert.rejects(da.editions.list(content), ForbiddenError);
  await assert.rejects(da.editions.names(officer), ForbiddenError);

  // The rest stays shut: another area, a meeting's setup, its reviews, and everything that is the admins' alone.
  await assert.rejects(da.contactMessages.list(officer), ForbiddenError);
  await assert.rejects(
    da.editions.update(officer, "ed-a", { city: "Elsewhere" } as never),
    ForbiddenError,
  );
  await assert.rejects(da.reviews.listAssignmentsForEdition(officer, "ed-a"), ForbiddenError);
  await assert.rejects(da.roles.listForEdition(officer, "ed-a"), ForbiddenError);
  await assert.rejects(da.mailForwards.list(officer), ForbiddenError);
  await assert.rejects(da.settings.update(officer, {}), ForbiddenError);
  await assert.rejects(
    da.officerAccess.set(officer, treasurerLine, {
      email: "tre@school.test",
      areas: ["awards", "registrations", "people"],
    }),
    ForbiddenError,
  );
});

test("access ends when the line is renamed, moved to the past officers, or removed by an admin", async () => {
  const officer = () => actorOf("u-tre", "tre@school.test");
  const line = { role: "Treasurer", sortOrder: 1 };

  // Moved to the past officers: the access is gone for good, so moving the line back does not return it.
  await da.branchOfficers.update(admin, treasurerLine, {
    ...line,
    section: "past",
    name: "Tre Asurer",
  });
  assert.equal(isOfficer(await officer()), false);
  await da.branchOfficers.update(admin, treasurerLine, {
    ...line,
    section: "officer",
    name: "Tre Asurer",
  });
  assert.equal(isOfficer(await officer()), false);
  assert.equal((await da.officerAccess.list(admin)).size, 0);
  await da.officerAccess.set(admin, treasurerLine, { email: "tre@school.test", areas: ["people"] });

  // A new name on the line is a new person: the old account's access goes.
  await da.branchOfficers.update(admin, treasurerLine, {
    ...line,
    section: "officer",
    name: "New Person",
  });
  assert.equal(isOfficer(await officer()), false);
  assert.equal((await da.officerAccess.list(admin)).size, 0);

  await da.officerAccess.set(admin, treasurerLine, { email: "tre@school.test", areas: ["awards"] });
  assert.equal(can(await officer(), "awards"), true);
  await da.officerAccess.remove(admin, treasurerLine);
  assert.equal(isOfficer(await officer()), false);
});

test("only an admin changes where the officers' mail goes, or a line that holds access", async () => {
  const content = { userId: "u-content", grants: [], areas: ["content"] } as unknown as Actor;
  const line = { section: "officer" as const, role: "Secretary", name: "Sec Retary" };
  // A current officer's email is where the officers' mail goes: adding, changing, or removing it is an admin's.
  await assert.rejects(
    da.branchOfficers.create(content, { ...line, email: "own@school.test" }),
    ValidationError,
  );
  const made = await da.branchOfficers.create(admin, { ...line, email: "sec@school.test" });
  for (const change of [
    { email: "own@school.test" },
    { email: null },
    { section: "past" as const },
  ]) {
    await assert.rejects(
      da.branchOfficers.update(content, made.id, { ...line, email: "sec@school.test", ...change }),
      ValidationError,
    );
  }
  await assert.rejects(da.branchOfficers.remove(content, made.id), ValidationError);
  // The rest of the line is theirs to edit, and so is a line with no email and no access.
  const edited = await da.branchOfficers.update(content, made.id, {
    ...line,
    email: "sec@school.test",
    affiliation: "A School",
  });
  assert.equal(edited.affiliation, "A School");
  const plain = await da.branchOfficers.create(content, { ...line, name: "No Mail" });
  await da.branchOfficers.remove(content, plain.id);

  // A line that holds access keeps its name and place until an admin changes them.
  await da.officerAccess.set(admin, treasurerLine, { email: "tre@school.test", areas: ["people"] });
  const treasurer = { section: "officer" as const, role: "Treasurer", sortOrder: 1 };
  await assert.rejects(
    da.branchOfficers.update(content, treasurerLine, { ...treasurer, name: "Someone Else" }),
    ValidationError,
  );
  await assert.rejects(da.branchOfficers.remove(content, treasurerLine), ValidationError);
  assert.equal((await da.officerAccess.list(admin)).size, 1);
  await da.branchOfficers.remove(admin, made.id);
});
