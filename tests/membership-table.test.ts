import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import type { Actor } from "../app/lib/data-access";
import { readMemberListCsv, stagingSql } from "../scripts/member-list-sql";
import { openTestData } from "./d1";

// Registrations, dues and the lines of the branch's list are one table (drizzle/0117). All invented.
let mf: Miniflare;
let d1: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const NOW = Date.UTC(2027, 0, 15);

before(async () => {
  ({ mf, da } = await openTestData());
  d1 = await mf.getD1Database("DB");
  await d1.batch([
    d1.prepare(
      "INSERT INTO person (id, display_name, institution, created_at, updated_at) VALUES ('p-mo', 'Mo Vance', 'Rice University', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO person_name (id, person_id, name, normalized, created_at) VALUES ('n-mo', 'p-mo', 'Mo Vance', 'mo vance', 1)",
    ),
  ]);
  const csv =
    "First,Last,Email,Membership,Affiliation\nMo,Vance,mo@example.org,Student,Rice University\n";
  for (const statement of stagingSql(readMemberListCsv(csv), "2026-12-10").split(/;\n/)) {
    const body = statement.replace(/^--.*\n/gm, "").trim();
    if (body) await d1.prepare(body).run();
  }
});
after(() => mf.dispose());

const rows = async () =>
  (await d1.prepare("SELECT kind, person_id FROM membership ORDER BY kind").all()).results;

test("a loaded list line is read back from the person and from the members list", async () => {
  assert.deepEqual(await rows(), [{ kind: "list", person_id: null }]);
  assert.equal((await da.memberList.loadMemberList(admin)).memberships, 1);
  assert.deepEqual(await rows(), [{ kind: "list", person_id: "p-mo" }]);

  const own = (await da.people.get(admin, "p-mo")).membership;
  assert.equal(own?.kind, "list");
  assert.equal(own?.category, "Student");
  const [member] = await da.memberships.list(admin, {}, NOW);
  assert.deepEqual(
    { id: member.personId, kind: member.kind, email: member.email, category: member.category },
    { id: "p-mo", kind: "list", email: "mo@example.org", category: "Student" },
  );
});

test("a merge moves the line to the winner and a split gives it back by its printed name", async () => {
  await d1
    .prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-win', 'Max Orr', 1, 1)",
    )
    .run();
  await da.people.merge(admin, "p-win", "p-mo");
  assert.deepEqual(await rows(), [{ kind: "list", person_id: "p-win" }]);
  await da.people.split(admin, "p-mo");
  assert.deepEqual(await rows(), [{ kind: "list", person_id: "p-mo" }]);
});

test("the database holds a person on every row but a list line", async () => {
  await assert.rejects(
    d1.prepare("INSERT INTO membership (kind, starts_at, ends_at) VALUES ('dues', 1, 2)").run(),
    /only a line of the membership list can lack a person/,
  );
  await assert.rejects(
    d1.prepare("INSERT INTO membership (kind, starts_at, ends_at) VALUES ('list', 1, 2)").run(),
    /has its batch, names and address/,
  );
});

test("deleting a person takes their dues and leaves their list line waiting", async () => {
  await d1
    .prepare(
      "INSERT INTO membership (person_id, kind, starts_at, ends_at) VALUES ('p-mo', 'dues', 1, 2)",
    )
    .run();
  await d1.prepare("DELETE FROM person WHERE id = 'p-mo'").run();
  assert.deepEqual(await rows(), [{ kind: "list", person_id: null }]);
});
