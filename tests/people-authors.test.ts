import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { getMeetingImporter, type Actor } from "../app/lib/data-access";
import { openTestData } from "./d1";

// Linking abstract authors to people (migration 0048): the same name at a compatible institution is one person across
// meetings, an initial-only first name is never matched, and an award points at the abstract that won.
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
  await da.abstracts.setContributors(m.actor, created.id, {
    affiliations: [{ institution }],
    authors: names.map(([firstName, lastName], i) => ({
      firstName,
      lastName,
      isPresenting: i === 0,
      affiliationOrdinals: [1],
    })),
  });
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
