import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { getMeetingImporter, type Actor } from "../app/lib/data-access";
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

async function meeting(slug: string, year: number, startsAt: number) {
  const importer = getMeetingImporter(env);
  const systemUser = await importer.ensureSystemUser();
  const actor = { userId: systemUser, grants: [{ role: "admin", editionId: null }] } as Actor;
  const edition = await importer.createArchivedEdition(actor, {
    slug,
    name: `${year} spring`,
    season: "spring",
    year,
    status: "archived",
    meetingStartsAt: new Date(startsAt),
    meetingEndsAt: null,
    venueName: null,
    city: null,
  });
  return { importer, actor, edition };
}

async function abstractBy(
  m: Awaited<ReturnType<typeof meeting>>,
  title: string,
  authors: [string, string][],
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
  await da.abstracts.setContributors(m.actor, created.id, {
    affiliations: [{ institution: "Rice University" }],
    authors: authors.map(([firstName, lastName], i) => ({
      firstName,
      lastName,
      isPresenting: i === 0,
      affiliationOrdinals: [1],
    })),
  });
}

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
  await abstractBy(spring26, "Phage <i>lambda</i> Cycles", [
    ["Ada", "Quillfeather"],
    ["Bo", "Rivera"],
  ]);
  await abstractBy(spring27, "Phage Lambda Cycles", [["Ada", "Quillfeather"]]);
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
  assert.deepEqual(first, { attached: 1, updated: 0, unchanged: 0, unmatched: 2, conflicts: 0 });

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
    attached: 0,
    updated: 0,
    unchanged: 1,
    unmatched: 2,
    conflicts: 0,
  });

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
});

test("an address already on another person is a conflict and is not moved; a known address attaches without a title match", async () => {
  const m = await meeting("spring-2028", 2028, Date.UTC(2028, 3, 1));
  await abstractBy(m, "Soil Microbes", [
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
