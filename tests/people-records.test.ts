import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { isActive, meetingsAttended } from "../app/lib/data-access/people-activity";
import { personIdForEmail } from "../app/lib/data-access/people-find";
import { getDb } from "../app/db/index.server";
import { insertUser, openTestData } from "./d1";

// Whose record an address, a list line, or a merge leads to: an unconfirmed address is nobody's, a deleted account's
// addresses stay gone, a changed sign-in address keeps its record, and merged records read as one. All invented.
let mf: Miniflare;
let d1: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;

const run = (sql: string, ...values: unknown[]) =>
  d1
    .prepare(sql)
    .bind(...values)
    .run();
const find = (email: string) => personIdForEmail(getDb({ DB: d1 } as unknown as Env), email);

async function person(id: string, name: string, institution: string | null = null) {
  await run(
    "INSERT INTO person (id, display_name, institution, created_at, updated_at) VALUES (?, ?, ?, 1, 1)",
    id,
    name,
    institution,
  );
  await da.people.addName(admin, id, name);
}
const address = (
  personId: string,
  email: string,
  source: "record" | "account" | "imported" = "record",
  verified = 0,
) =>
  run(
    "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES (?, ?, ?, ?, ?, 1)",
    `e-${email}`,
    personId,
    email,
    source,
    verified,
  );
const listLine = (given: string, family: string, email: string, affiliation: string) =>
  run(
    "INSERT INTO membership (kind, batch, given_name, family_name, email, category, affiliation, starts_at, ends_at) VALUES ('list', 'b', ?, ?, ?, 'Student', ?, 1, 2)",
    given,
    family,
    email,
    affiliation,
  );
const lineOwner = async (email: string) =>
  (
    await d1
      .prepare("SELECT person_id AS id FROM membership WHERE email = ?")
      .bind(email)
      .first<{ id: string | null }>()
  )?.id ?? null;
const officer = (name: string, affiliation: string) =>
  da.branchOfficers.create(admin, { section: "past", role: "Archivist", name, affiliation });
const onFile = async (email: string) =>
  d1
    .prepare("SELECT person_id, source FROM person_email WHERE email = ?")
    .bind(email)
    .first<{ person_id: string; source: string }>();

before(async () => {
  ({ mf, da } = await openTestData());
  d1 = await mf.getD1Database("DB");
});
after(() => mf.dispose());

test("an address typed and never confirmed gives its typist no line of a list", async () => {
  const typist = { id: "u-typist", email: "typist@example.org", name: "Typ Ist" };
  await da.people.addAddress(typist, "owner@example.org");
  await da.people.addAddress(typist, "guest@example.org");
  await listLine("Owen", "Ownerby", "owner@example.org", "Rice University");
  await run(
    "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-a', 'spring-2020', 'A', 'spring', 2020, 'complete', 1, 1)",
  );
  await run(
    "INSERT INTO contact_import (batch, event_label, edition_id, role, given_name, family_name, email, abstract_title) VALUES ('b', 'A', 'ed-a', 'submitter', 'Gus', 'Guestly', 'guest@example.org', 'T')",
  );
  const mine = await find(typist.email);
  // Nor a meeting its owner was listed at.
  assert.deepEqual(await meetingsAttended(getDb({ DB: d1 } as unknown as Env), mine!), []);
  await da.memberList.loadMemberList(admin);
  await da.people.linkEverythingNow();
  for (const email of ["owner@example.org", "guest@example.org"]) {
    const row = await onFile(email);
    assert.equal(row?.source, "imported", email);
    assert.notEqual(row?.person_id, mine, email);
  }
  await insertUser(d1, "u-owner", "owner@example.org").run();
  await da.people.proveSignInAddress("u-owner");
  assert.equal(await find("owner@example.org"), await lineOwner("owner@example.org"));
  assert.equal((await da.people.recordForEmail(typist.email))?.membership, null);
});

test("an address typed and never confirmed is no evidence of its typist's school", async () => {
  const typist = { id: "u-namesake", email: "namesake@example.org", name: "Nell Qprinted" };
  await da.people.addAddress(typist, "nell@unt.edu");
  const line = await officer("Nell Qprinted", "University of North Texas");
  await da.people.linkEverythingNow();
  const linked = await d1
    .prepare("SELECT person_id FROM branch_officer WHERE id = ?")
    .bind(line.id)
    .first<{ person_id: string | null }>();
  assert.notEqual(linked?.person_id, await find(typist.email));
  assert.equal((await da.people.recordForEmail(typist.email))?.officers.length, 0);
});

test("deleting an account removes the person's addresses, and no job files them again", async () => {
  await insertUser(d1, "u-gone", "gone@example.org", "Gone Person").run();
  await person("p-gone", "Gone Person", "Rice University");
  await address("p-gone", "gone@example.org", "account", 1);
  await address("p-gone", "gone2@example.org", "account", 1);
  await address("p-gone", "gone3@example.org", "imported");
  await address("p-gone", "someone@example.org", "account");
  await listLine("Gone", "Person", "gone@example.org", "Rice University");
  for (const email of ["Gone@example.org", "gone3@example.org", "someone@example.org"]) {
    await run(
      "INSERT INTO contact_import (batch, event_label, edition_id, role, given_name, family_name, email, abstract_title) VALUES ('b', 'A', 'ed-a', 'submitter', 'Gone', 'Person', ?, 'T')",
      email,
    );
  }
  await run(
    "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES ('rc', 'ed-a', 'attendance', 'Student', 0, 1)",
  );
  await run(
    "INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, dietary, total_cents, created_at, updated_at) VALUES ('r-gone', 'ed-a', 'u-owner', 'rc', 'Student', 'Gone', 'Person', 'gone2@example.org', 'vegan', 0, 1, 1)",
  );
  for (const email of ["gone@example.org", "gone2@example.org", "someone@example.org"])
    await da.undeliverable.mark(email, "hard_bounce");

  await da.account.handOverRecords("u-gone");
  await da.people.linkEverythingNow();
  await da.memberList.loadMemberList(admin);
  await da.undeliverable.markKnown([{ email: "gone2@example.org", reason: "hard_bounce" }]);

  const left = await d1
    .prepare("SELECT email FROM person_email WHERE person_id = 'p-gone'")
    .all<{ email: string }>();
  assert.deepEqual(left.results, []);
  // An address they typed and never confirmed may be another person's: its own staged line and mark are untouched.
  assert.deepEqual(
    [
      ...(
        await da.undeliverable.among([
          "gone@example.org",
          "gone2@example.org",
          "someone@example.org",
        ])
      ).keys(),
    ],
    ["someone@example.org"],
  );
  const staged = await d1
    .prepare("SELECT email FROM contact_import WHERE family_name = 'Person'")
    .all<{ email: string }>();
  assert.deepEqual(staged.results, [{ email: "someone@example.org" }]);
  assert.equal(
    (
      await d1
        .prepare("SELECT dietary FROM registration WHERE id = 'r-gone'")
        .first<{ dietary: null }>()
    )?.dietary,
    null,
  );
});

test("a person named on a public page loses the addresses they added and keeps the branch's", async () => {
  await insertUser(d1, "u-pub", "pub@example.org", "Pub Lic").run();
  await person("p-pub", "Pub Lic", "Rice University");
  await address("p-pub", "pub@example.org");
  await address("p-pub", "pub.home@example.org", "account", 1);
  const line = await officer("Pub Lic", "Rice University");
  await run("UPDATE branch_officer SET person_id = 'p-pub' WHERE id = ?", line.id);
  await da.account.handOverRecords("u-pub");
  assert.equal((await onFile("pub@example.org"))?.person_id, "p-pub");
  assert.equal(await onFile("pub.home@example.org"), null);
});

test("a changed sign-in address keeps the record, unless it is proved for someone else", async () => {
  await person("p-move", "Mo Ver");
  await address("p-move", "old@example.org", "account", 1);
  await run("UPDATE person_email SET preferred = 1 WHERE email = 'old@example.org'");
  await person("p-other", "Oth Er");
  await address("p-other", "claimed@example.org", "account");
  await address("p-other", "theirs@example.org");
  await da.people.moveSignInAddress("Old@example.org", "Claimed@example.org");
  assert.equal(await find("claimed@example.org"), "p-move");
  const mine = await da.people.addressesFor({ id: "u", email: "claimed@example.org", name: null });
  assert.deepEqual(mine?.addresses.map((a) => [a.email, a.preferred]).sort(), [
    ["claimed@example.org", true],
    ["old@example.org", false],
  ]);
  await da.people.moveSignInAddress("claimed@example.org", "theirs@example.org");
  assert.equal(await find("theirs@example.org"), "p-other");
  await da.people.moveSignInAddress("nobody@example.org", "new@example.org");
  assert.equal(await onFile("new@example.org"), null);
});

test("merged records share their addresses, one preferred, and the No Email filter sees them", async () => {
  await person("p-keep", "Kay Eeper");
  await person("p-dupe", "K Eeper Dupe");
  await address("p-dupe", "kay@example.org", "account", 1);
  await address("p-dupe", "kay2@example.org", "account", 1);
  const noEmail = async () =>
    (
      await da.people.page(admin, {
        q: "Kay Eeper",
        show: "no-email",
        sort: "name",
        dir: "asc",
        limit: 10,
        offset: 0,
      })
    ).total;
  assert.equal(await noEmail(), 1);
  await da.people.merge(admin, "p-keep", "p-dupe");
  assert.equal(await noEmail(), 0);
  assert.equal((await da.people.get(admin, "p-keep")).emails.length, 2);
  await address("p-keep", "kay3@example.org", "account", 1);
  const me = { id: "u", email: "kay@example.org", name: null };
  await da.people.setPreferred(me, "e-kay3@example.org");
  await da.people.setPreferred(me, "e-kay2@example.org");
  assert.deepEqual(
    (await da.people.addressesFor(me))?.addresses.filter((a) => a.preferred).map((a) => a.email),
    ["kay2@example.org"],
  );
});

test("a merged record's spelling and school both lead to the person kept", async () => {
  await person("p-win", "Wanda Winner", "Baylor University");
  await person("p-lost", "Wendy Loster", "Rice University");
  await da.people.merge(admin, "p-win", "p-lost");
  // Its main school: a later line printed there joins the person kept.
  const line = await officer("Wendy Loster", "Rice University");
  await da.people.linkOfficersAndAwardees(admin);
  const [linked] = (await da.branchOfficers.listAll(admin)).filter((o) => o.id === line.id);
  assert.equal(linked.personId, "p-win");
  // Its spelling: the review page offers the person kept, and the answer is taken.
  await listLine("Wendy", "Loster", "wendy@example.org", "University of Houston");
  await da.memberList.loadMemberList(admin);
  assert.equal(await lineOwner("wendy@example.org"), null);
  const offered = (await da.memberList.peopleNamed(admin, ["Wendy Loster"])).get("wendy loster");
  assert.deepEqual(
    offered?.map((p) => p.id),
    ["p-win"],
  );
  assert.equal(await da.memberList.linkMemberListPeople(admin, "Wendy Loster", "p-win"), 1);
});

test("two merges of a pair into each other leave one of them standing", async () => {
  await person("p-a", "Abe Crossly");
  await person("p-b", "Bea Crossly");
  const line = await officer("Abe Crossly", "Rice University");
  await run("UPDATE branch_officer SET person_id = 'p-a' WHERE id = ?", line.id);
  const results = await Promise.allSettled([
    da.people.merge(admin, "p-a", "p-b"),
    da.people.merge(admin, "p-b", "p-a"),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const [kept, ...rest] = await da.people.list(admin, "Crossly");
  assert.equal(rest.length, 0);
  assert.equal((await da.people.get(admin, kept.id)).officers.length, 1);
});

test("undoing the first merge of a chain brings its rows back from the end of the chain", async () => {
  for (const [id, name] of [
    ["p-1", "Una First"],
    ["p-2", "Dos Second"],
    ["p-3", "Tre Third"],
  ])
    await person(id, name);
  const line = await officer("Una First", "Rice University");
  await run("UPDATE branch_officer SET person_id = 'p-1' WHERE id = ?", line.id);
  await da.people.merge(admin, "p-2", "p-1");
  await da.people.merge(admin, "p-3", "p-2");
  await da.people.split(admin, "p-1");
  assert.equal((await da.people.get(admin, "p-1")).officers.length, 1);
  assert.equal((await da.people.get(admin, "p-3")).officers.length, 0);
});

test("the unlinked-names count leaves out a test meeting", async () => {
  const before = await da.people.countUnlinkedNames(admin);
  await run(
    "INSERT INTO edition (id, slug, name, season, year, status, is_test, created_at, updated_at) VALUES ('ed-t', 'test-1', 'T', 'fall', 2030, 'review', 1, 1, 1)",
  );
  await run(
    "INSERT INTO meeting_role (id, edition_id, role, name, created_at, updated_at) VALUES ('mr-t', 'ed-t', 'judge', 'Only Testing', 1, 1)",
  );
  assert.equal(await da.people.countUnlinkedNames(admin), before);
});

test("the active window counts whole months back, to the month's last day when the day does not exist", () => {
  const may31 = Date.UTC(2027, 4, 31);
  // Three months before May 31 is February 28: March 1 and 2 are inside the window, February 27 is not.
  assert.equal(isActive(Date.UTC(2027, 2, 1), 3, may31), true);
  assert.equal(isActive(Date.UTC(2027, 1, 28), 3, may31), true);
  assert.equal(isActive(Date.UTC(2027, 1, 27), 3, may31), false);
  assert.equal(isActive(Date.UTC(2026, 4, 15), 12, Date.UTC(2027, 4, 15)), true);
});
