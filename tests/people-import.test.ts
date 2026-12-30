import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { acceptedAbstract, archivedMeeting } from "./meeting-fixtures";
import { ForbiddenError } from "../app/lib/data-access/core";
import { personIdForEmail } from "../app/lib/data-access/people-find";
import { getDb } from "../app/db/index.server";
import { openTestData } from "./d1";

// Imported contact addresses (migration 0065): staged in contact_import with SQL, attached to a person found by the
// meeting's abstract and author or by an address already on file, never by a name alone, and never signing anyone in.
let mf: Miniflare;
let env: Env;
let d1: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const nobody: Actor = { userId: "u-x", grants: [] } as Actor;
const MARCH = Date.UTC(2026, 2, 14);
const APRIL = Date.UTC(2027, 3, 10);

before(async () => {
  ({ mf, da } = await openTestData());
  d1 = await mf.getD1Database("DB");
  env = { DB: d1 } as unknown as Env;
});

after(() => mf.dispose());

const meeting = (slug: string, year: number, startsAt: number) =>
  archivedMeeting(env, slug, year, startsAt);

async function stage(
  edition: string | null,
  role: string,
  given: string,
  family: string,
  email: string,
  title: string,
) {
  await d1
    .prepare(
      "INSERT INTO contact_import (batch, event_label, edition_id, role, given_name, family_name, email, abstract_title) VALUES ('b1', 'Spring', ?, ?, ?, ?, ?, ?)",
    )
    .bind(edition, role, given, family, email, title)
    .run();
}

const emailRow = (email: string) =>
  d1
    .prepare("SELECT person_id, source, verified, last_used_at FROM person_email WHERE email = ?")
    .bind(email)
    .first<{ person_id: string; source: string; verified: number; last_used_at: number | null }>();

test("imported addresses attach by abstract and author, report the rest, and never sign anyone in", async () => {
  const spring26 = await meeting("spring-2026", 2026, MARCH);
  const spring27 = await meeting("spring-2027", 2027, APRIL);
  await acceptedAbstract(da, spring26, "Phage <i>lambda</i> Cycles", [
    ["Ada", "Quillfeather"],
    ["Bo", "Rivera"],
  ]);
  await acceptedAbstract(da, spring27, "Phage Lambda Cycles", [["Ada", "Quillfeather"]]);
  await da.people.linkAuthors(admin);

  await stage(
    spring26.edition.id,
    "presenting",
    "Ada",
    "Quillfeather",
    "Ada@Example.org",
    "phage lambda cycles",
  );
  await stage(
    spring26.edition.id,
    "coauthor",
    "Zed",
    "Nobody",
    "zed@example.org",
    "Phage Lambda Cycles",
  );
  await stage(null, "submitter", "Pat", "Nowhere", "pat@example.org", "Untitled");

  await assert.rejects(da.people.attachImportedAddresses(nobody), ForbiddenError);
  const first = await da.people.attachImportedAddresses(admin);
  // Zed is on no abstract and no person has his name, so he is a new person; Pat names no meeting.
  assert.deepEqual(first, {
    created: 1,
    attached: 2,
    updated: 0,
    unchanged: 0,
    unmatched: 1,
    conflicts: 0,
  });
  const zed = await emailRow("zed@example.org");
  assert.equal(
    (await d1.prepare("SELECT display_name FROM person WHERE id = ?").bind(zed?.person_id).first())
      ?.display_name,
    "Zed Nobody",
  );

  const row = await emailRow("ada@example.org");
  assert.equal(row?.source, "imported");
  assert.equal(row?.verified, 0);
  assert.equal(row?.last_used_at, MARCH);
  // A contact, not a sign-in: the address finds no one until it is verified.
  assert.equal(await personIdForEmail(getDb(env), "ada@example.org"), null);
  await d1.prepare("UPDATE person_email SET verified = 1 WHERE email = 'ada@example.org'").run();
  assert.equal(await personIdForEmail(getDb(env), "ada@example.org"), row?.person_id);
  await d1.prepare("UPDATE person_email SET verified = 0 WHERE email = 'ada@example.org'").run();

  // Idempotent.
  assert.deepEqual(await da.people.attachImportedAddresses(admin), {
    created: 0,
    attached: 0,
    updated: 0,
    unchanged: 2,
    unmatched: 1,
    conflicts: 0,
  });

  // A name a person already has, with nothing else tying the address to them, waits for the review page.
  await stage(spring27.edition.id, "coauthor", "Bo", "Rivera", "bo@example.org", "Another Title");
  const named = await da.people.attachImportedAddresses(admin);
  assert.equal(named.created, 0);
  assert.equal(await emailRow("bo@example.org"), null);

  // The same address for a later meeting raises last_used_at to the newer start; an older one never lowers it.
  await stage(
    spring27.edition.id,
    "presenting",
    "Ada",
    "Quillfeather",
    "ada@example.org",
    "Phage Lambda Cycles",
  );
  const second = await da.people.attachImportedAddresses(admin);
  assert.equal(second.updated, 1);
  assert.equal((await emailRow("ada@example.org"))?.last_used_at, APRIL);
  await stage(
    spring26.edition.id,
    "presenting",
    "Ada",
    "Quillfeather",
    "ada@example.org",
    "Phage Lambda Cycles",
  );
  assert.equal((await da.people.attachImportedAddresses(admin)).updated, 0);
  assert.equal((await emailRow("ada@example.org"))?.last_used_at, APRIL);

  const { total, problems } = await da.people.importProblems(admin, 1, 10);
  assert.equal(total, 2);
  assert.deepEqual(
    problems.map((p) => p.kind),
    ["unmatched", "unmatched"],
  );
  assert.ok(problems.some((p) => p.reason.includes("review page")));
});

test("an address already on another person is a conflict and is not moved; a known address attaches without a title match", async () => {
  const m = await meeting("spring-2028", 2028, Date.UTC(2028, 3, 1));
  await acceptedAbstract(da, m, "Soil Microbes", [
    ["Cy", "Dunmore"],
    ["Di", "Eastwood"],
  ]);
  await da.people.linkAuthors(admin);
  const people = await da.people.list(admin, "Dunmore");
  const eastwood = (await da.people.list(admin, "Eastwood"))[0];
  assert.equal(people.length, 1);
  await d1
    .prepare(
      "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES ('pe-own', ?, 'shared@example.org', 'record', 1, 0)",
    )
    .bind(eastwood.id)
    .run();
  await stage(m.edition.id, "presenting", "Cy", "Dunmore", "shared@example.org", "Soil Microbes");
  // No abstract fits this title, but the address is on file for Eastwood.
  await stage(null, "submitter", "Di", "Eastwood", "shared@example.org", "Something Else");
  const report = await da.people.attachImportedAddresses(admin);
  assert.equal(report.conflicts, 1);
  assert.equal(report.attached, 0);
  assert.equal((await emailRow("shared@example.org"))?.person_id, eastwood.id);
});

test("last active is the later of an address's meeting and a meeting presented at", async () => {
  const person = (await da.people.list(admin, "Quillfeather"))[0];
  const detail = await da.people.get(admin, person.id);
  // Presented at the 2027 meeting; the address was last used for it too.
  assert.equal(detail.lastActive, APRIL);
  const members = await da.memberships.list(admin);
  assert.ok(Array.isArray(members));
});

test("the nightly people job links new authors and files their imported addresses without anyone pressing a button", async () => {
  const later = await meeting("spring-2030", 2030, Date.UTC(2030, 3, 1));
  await acceptedAbstract(da, later, "Biofilms on Steel", [["Cy", "Nightjob"]]);
  await stage(
    later.edition.id,
    "presenting",
    "Cy",
    "Nightjob",
    "cy@example.org",
    "Biofilms on Steel",
  );

  const run = await da.people.linkEverythingNow();
  assert.ok(run.authors.linked + run.authors.created >= 1, "the new author is tied to a person");
  assert.equal(run.imported.attached, 1);
  assert.ok(!("suggestions" in run.authors), "names stay out of the job's log");
  const row = await emailRow("cy@example.org");
  assert.equal(row?.source, "imported");
  assert.equal(row?.verified, 0);

  const record = await da.people.get(admin, row!.person_id);
  assert.deepEqual(
    record.meetings.map((m) => [m.slug, m.ties]),
    [["spring-2030", ["presented", "listed_presenting"]]],
    "the meeting shows with how it is known: the abstract and the imported list",
  );

  const again = await da.people.linkEverythingNow();
  assert.equal(again.imported.attached, 0, "a second night changes nothing");
});

test("an address a submitter types beside a name never reaches that name's record", async () => {
  const [person] = await da.people.list(admin, "Eastwood");
  const m = await meeting("spring-2031", 2031, Date.UTC(2031, 3, 1));
  await d1.batch([
    d1.prepare(
      "INSERT INTO user (id, email, name, created_at, updated_at) VALUES ('u-typed', 'typed@example.org', 'Typed Name', 1, 1)",
    ),
    d1
      .prepare(
        "INSERT INTO abstract (id, edition_id, submitter_id, title, status, created_at, updated_at) VALUES ('ab-typed', ?, 'u-typed', 'Typed', 'submitted', 1, 1)",
      )
      .bind(m.edition.id),
    d1
      .prepare(
        "INSERT INTO author (id, abstract_id, first_name, last_name, email, user_id, person_id, ordinal, is_presenting, created_at) VALUES ('au-typed', 'ab-typed', 'Di', 'Eastwood', 'typed@example.org', 'u-typed', ?, 1, 1, 1)",
      )
      .bind(person.id),
  ]);
  await da.people.linkEverythingNow();
  await da.people.collectEmails(
    admin,
    (await da.people.collectEmails(admin)).waiting.map((w) => `${w.personId}:${w.email}`),
  );
  await da.people.proveSignInAddress("u-typed");
  assert.equal(await da.people.recordForEmail("typed@example.org"), null);
});

// The outside list often spells a title another way. The person who is an author under that name at that meeting is
// still the one: the address attaches. The same name at another meeting only is no tie, and waits for review.
test("an address attaches to the one author of that name at that meeting when the title differs", async () => {
  const here = await meeting("spring-2035", 2035, Date.UTC(2035, 3, 1));
  const there = await meeting("spring-2036", 2036, Date.UTC(2036, 3, 1));
  await acceptedAbstract(da, here, "Biofilms of the Gulf Coast", [["Cy", "Okonkwo-Reyes"]]);
  await da.people.linkAuthors(admin);
  await stage(
    here.edition.id,
    "coauthor",
    "Cy",
    "Okonkwo-Reyes",
    "cy@example.org",
    "Gulf biofilms",
  );
  await stage(there.edition.id, "coauthor", "Cy", "Okonkwo-Reyes", "cy2@example.org", "Other");
  await da.people.attachImportedAddresses(admin);
  const row = await emailRow("cy@example.org");
  assert.ok(row?.person_id, "the address is on the author's record");
  assert.equal(row?.verified, 0);
  assert.equal(await emailRow("cy2@example.org"), null);
});

test("two addresses under one new name make one person only when they share an abstract or a school", async () => {
  const here = await meeting("spring-2041", 2041, Date.UTC(2041, 3, 1));
  const there = await meeting("spring-2042", 2042, Date.UTC(2042, 3, 1));
  // The same meeting's abstract under both addresses: one person.
  await stage(here.edition.id, "presenting", "Wren", "Abernathy", "wren@a.example", "Phage hunt");
  await stage(here.edition.id, "presenting", "Wren", "Abernathy", "wren@b.example", "Phage hunt");
  // The name alone, at another meeting with another abstract: a namesake, left for the review page.
  await stage(there.edition.id, "presenting", "Wren", "Abernathy", "other@c.example", "Soil fungi");
  await da.people.attachImportedAddresses(admin);
  const [a, b] = [await emailRow("wren@a.example"), await emailRow("wren@b.example")];
  assert.ok(a?.person_id && a.person_id === b?.person_id);
  assert.equal(await emailRow("other@c.example"), null);
});
