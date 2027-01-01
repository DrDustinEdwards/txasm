import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ValidationError } from "../app/lib/data-access";
import { saveName } from "../app/lib/account-actions.server";
import { openTestData } from "./d1";

// One fact, one place: a name saved on /account is the record's name, a speaker or moderator entered on the program is
// on the person's record, and a linked document's season and year are its meeting's. All names invented.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const ADDRESS = "vera@example.org";

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed', 'spring-2031', 'Sample meeting', 'spring', 2031, 'complete', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person (id, display_name, institution, created_at, updated_at) VALUES ('p', 'Vera Quill', 'Sample University', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_name (id, person_id, name, normalized, created_at) VALUES ('n', 'p', 'Vera Quill', 'vera quill', 1)",
    ),
    db.prepare(
      `INSERT INTO person_email (id, person_id, email, created_at) VALUES ('pe', 'p', '${ADDRESS}', 1)`,
    ),
  ]);
});
after(() => mf.dispose());

const record = async () => (await da.people.recordForEmail(ADDRESS))!;

test("a name saved on the account is the name on the record", async () => {
  const auth = { api: { updateUser: async () => ({}) } } as never;
  const saved = await saveName(auth, new Request("https://example.org"), " Vera  Tansy ", (name) =>
    da.people.rename({ email: ADDRESS }, name),
  );
  assert.deepEqual(saved, { nameSaved: "Name saved." });
  const { person } = await record();
  assert.deepEqual(
    [person.displayName, person.givenName, person.familyName],
    ["Vera Tansy", "Vera", "Tansy"],
  );
  const spellings = await db.prepare("SELECT name FROM person_name WHERE person_id = 'p'").all();
  assert.deepEqual(spellings.results.map((r) => r.name).sort(), ["Vera Quill", "Vera Tansy"]);
});

test("a speaker or moderator entered once is on the program and the record", async () => {
  await assert.rejects(
    da.invitedSpeakers.create(admin, {
      editionId: "ed",
      name: "Vera Tansy",
      email: "nobody@example.org",
    }),
    ValidationError,
  );
  // By name and school, as other printed names are matched.
  await da.invitedSpeakers.create(admin, {
    editionId: "ed",
    name: "Vera Quill",
    affiliation: "Sample University",
    talkTitle: "A talk",
  });
  await da.people.linkOfficersAndAwardees(admin);
  // By address.
  const session = await da.programSessions.create(admin, {
    editionId: "ed",
    title: "A session",
    moderator: "Vera Tansy",
    moderatorEmail: ADDRESS,
  });
  const served = async () => (await record()).roles.map((r) => `${r.role}: ${r.note}`).sort();
  assert.deepEqual(await served(), ["moderator: A session", "speaker: A talk"]);
  assert.deepEqual((await record()).meetings[0]?.ties, ["served"]);
  // The link stays while the name reads the same, goes with another name, and a declined entry is not listed.
  await da.programSessions.update(admin, session.id, { moderator: "Vera Tansy" });
  assert.equal((await served()).length, 2);
  await da.programSessions.update(admin, session.id, { moderator: "Otto Fen" });
  assert.deepEqual(await served(), ["speaker: A talk"]);
  await db.prepare("UPDATE invited_speaker SET invitation = 'declined'").run();
  assert.deepEqual(await served(), []);
});

test("a linked document reports its meeting's season and year", async () => {
  const made = await da.documents.create(admin, {
    category: "program",
    title: "Sample program",
    editionId: "ed",
    season: "fall",
    year: 1999,
    r2Key: "documents/sample.pdf",
    publish: true,
  });
  await da.documents.publish(admin, made.id);
  const seat = async () => {
    const [doc] = await da.documents.listByCategory("program");
    return [doc.season, doc.year];
  };
  assert.deepEqual(await seat(), ["spring", 2031]);
  await da.editions.rename(admin, "ed", { name: "Sample meeting", season: "fall", year: 2032 });
  assert.deepEqual(await seat(), ["fall", 2032]);
  assert.equal((await da.documents.listMeetingDocuments())[0]?.year, 2032);
  assert.equal((await da.documents.listRecent(["program"], 1))[0]?.year, 2032);
  assert.equal((await da.documents.getBySlug(made.slug))?.season, "fall");
});
