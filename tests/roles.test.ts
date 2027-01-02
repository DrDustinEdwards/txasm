import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError, NotFoundError, ValidationError } from "../app/lib/data-access";
import { openTestData } from "./d1";

// roles.grant and roles.revoke are the one way an account gains or loses a role: an admin only, never the admin role,
// one row per account, role and meeting, and a revoke that touches only the meeting it names.
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-a" }] } as Actor;
// A chair of another meeting: this meeting's roles are not theirs.
const chairB: Actor = {
  userId: "u-chair",
  grants: [{ role: "chair", editionId: "ed-b" }],
} as Actor;
const reader: Actor = { userId: "u-reader", grants: [] } as Actor;

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 1, 1), ('u-chair', 'chair@example.com', 1, 1), ('u-reader', 'reader@example.com', 1, 1), ('u-pat', 'pat@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-a', 'spring-2027', 'Sample meeting', 'spring', 2027, 'review', 1, 1), ('ed-b', 'fall-2027', 'Other meeting', 'fall', 2027, 'review', 1, 1)",
    ),
  ]);
});

after(() => mf.dispose());

const grants = async (userId = "u-pat") =>
  (
    await db
      .prepare(
        "SELECT role, edition_id, status FROM role_grant WHERE user_id = ? ORDER BY role, edition_id",
      )
      .bind(userId)
      .all<{ role: string; edition_id: string | null; status: string }>()
  ).results.map((r: { role: string; edition_id: string | null; status: string }) => [
    r.role,
    r.edition_id,
    r.status,
  ]);

test("an admin grants chair, reviewer and judge for a meeting, once each", async () => {
  for (const role of ["chair", "reviewer", "judge"] as const) {
    await da.roles.grant(admin, { email: "Pat@Example.com ", role, editionId: "ed-a" });
  }
  // Granting again is the same row, not a second one.
  await da.roles.grant(admin, { email: "pat@example.com", role: "judge", editionId: "ed-a" });
  assert.deepEqual(await grants(), [
    ["chair", "ed-a", "active"],
    ["judge", "ed-a", "active"],
    ["reviewer", "ed-a", "active"],
  ]);
});

test("the admin role cannot be granted or revoked through it", async () => {
  await assert.rejects(
    da.roles.grant(admin, {
      email: "reader@example.com",
      role: "admin" as never,
      editionId: "ed-a",
    }),
    ValidationError,
  );
  await assert.rejects(
    da.roles.revoke(admin, { userId: "u-reader", role: "admin" as never, editionId: "ed-a" }),
    ValidationError,
  );
  // Any other text is refused the same way, as is a revoke that names nobody.
  await assert.rejects(
    da.roles.revoke(admin, { userId: "u-reader", role: "emperor", editionId: "ed-a" }),
    ValidationError,
  );
  await assert.rejects(
    da.roles.revoke(admin, { userId: "", role: "chair", editionId: "ed-a" }),
    ValidationError,
  );
  assert.deepEqual(await grants("u-reader"), []);
});

test("a meeting's chair or an admin grants and revokes, not another meeting's chair and not a reader", async () => {
  for (const who of [chairB, reader]) {
    await assert.rejects(
      da.roles.grant(who, { email: "reader@example.com", role: "reviewer", editionId: "ed-a" }),
      ForbiddenError,
    );
    await assert.rejects(
      da.roles.revoke(who, { userId: "u-pat", role: "chair", editionId: "ed-a" }),
      ForbiddenError,
    );
  }
  assert.deepEqual(await grants("u-reader"), []);
  assert.equal((await grants()).length, 3);
});

test("a meeting's chair or an admin reads who holds its roles", async () => {
  for (const who of [chairB, reader]) {
    await assert.rejects(da.roles.listForEdition(who, "ed-a"), ForbiddenError);
  }
  assert.ok((await da.roles.listForEdition(admin, "ed-a")).length > 0);
  assert.ok((await da.roles.listForEdition(chair, "ed-a")).length > 0);
});

test("a grant needs an email address and a meeting that exists", async () => {
  for (const email of [" ", "not an address"]) {
    await assert.rejects(
      da.roles.grant(admin, { email, role: "reviewer", editionId: "ed-a" }),
      ValidationError,
    );
  }
  await assert.rejects(
    da.roles.grant(admin, { email: "new@example.com", role: "reviewer", editionId: "ed-none" }),
    NotFoundError,
  );
  // A refused grant makes no account.
  assert.equal(
    await db.prepare("SELECT id FROM user WHERE email = 'new@example.com'").first(),
    null,
  );
});

test("a role can go to someone who has not signed in: the account of that address is made once", async () => {
  const first = await da.roles.grant(admin, {
    email: "Later@Example.com",
    role: "judge",
    editionId: "ed-b",
  });
  const again = await da.roles.grant(admin, {
    email: "later@example.com",
    role: "judge",
    editionId: "ed-b",
  });
  assert.equal(again.userId, first.userId);
  assert.deepEqual(
    await db
      .prepare("SELECT email, email_verified FROM user WHERE id = ?")
      .bind(first.userId)
      .first(),
    { email: "later@example.com", email_verified: 0 },
  );
});

test("an account with no name is named by the person its address is on file for", async () => {
  await db.batch([
    db.prepare(
      "INSERT INTO person (id, display_name, institution, created_at, updated_at) VALUES ('p-rowan', 'Rowan Sample', 'Sample State University', 1, 1), ('p-typed', 'Typed Claim', NULL, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, source, verified, created_at) VALUES ('e1', 'p-rowan', 'rs@example.com', 'imported', 0, 1), ('e2', 'p-typed', 'tc@example.com', 'account', 0, 1)",
    ),
  ]);
  for (const email of ["rs@example.com", "tc@example.com"]) {
    for (const role of ["chair", "reviewer"] as const) {
      await da.roles.grant(admin, { email, role, editionId: "ed-b" });
    }
  }
  const named = (rows: { email: string; name: string | null }[]) =>
    Object.fromEntries(rows.map((r) => [r.email, r.name]));
  // An address somebody only typed on /account names nobody.
  for (const rows of [
    await da.roles.listForEdition(admin, "ed-b"),
    await da.roles.listOrganizers("ed-b"),
    await da.roles.listReviewersForEdition(admin, "ed-b"),
  ]) {
    assert.equal(named(rows)["rs@example.com"], "Rowan Sample");
    assert.equal(named(rows)["tc@example.com"], null);
  }
});

test("the person search finds by name and by address, for a role giver only", async () => {
  await db.batch([
    db.prepare(
      "INSERT INTO person (id, display_name, institution, created_at, updated_at) VALUES ('p-quill', 'Avery Quill', 'Example College', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, source, verified, preferred, created_at) VALUES ('e3', 'p-quill', 'avery.q@example.org', 'imported', 0, 0, 1)",
    ),
  ]);
  const expected = { name: "Avery Quill", school: "Example College", email: "avery.q@example.org" };
  assert.deepEqual(await da.roles.findPeople(admin, "ed-a", "quill"), [expected]);
  assert.deepEqual(await da.roles.findPeople(chair, "ed-a", "avery.q@"), [expected]);
  // An account with no name is found through its person record, once.
  assert.deepEqual(await da.roles.findPeople(admin, "ed-a", "Rowan"), [
    { name: "Rowan Sample", school: "Sample State University", email: "rs@example.com" },
  ]);
  assert.deepEqual(await da.roles.findPeople(admin, "ed-a", "rs@"), [
    { name: "Rowan Sample", school: "Sample State University", email: "rs@example.com" },
  ]);
  assert.ok((await da.roles.findPeople(admin, "ed-a", "example")).length <= 8);
  assert.deepEqual(await da.roles.findPeople(admin, "ed-a", "q"), []);
  for (const who of [chairB, reader]) {
    await assert.rejects(da.roles.findPeople(who, "ed-a", "quill"), ForbiddenError);
  }
});

test("a revoke takes one meeting's grant and leaves another's, and a grant after it is active again", async () => {
  await da.roles.grant(admin, { email: "pat@example.com", role: "reviewer", editionId: "ed-b" });
  await da.roles.revoke(admin, { userId: "u-pat", role: "reviewer", editionId: "ed-a" });
  assert.deepEqual(await grants(), [
    ["chair", "ed-a", "active"],
    ["judge", "ed-a", "active"],
    ["reviewer", "ed-b", "active"],
  ]);
  await da.roles.grant(admin, { email: "pat@example.com", role: "reviewer", editionId: "ed-a" });
  assert.deepEqual(await grants(), [
    ["chair", "ed-a", "active"],
    ["judge", "ed-a", "active"],
    ["reviewer", "ed-a", "active"],
    ["reviewer", "ed-b", "active"],
  ]);
  // A grant that was marked revoked in the old way is made active by the next grant.
  await db
    .prepare("UPDATE role_grant SET status = 'revoked' WHERE user_id = 'u-pat' AND role = 'judge'")
    .run();
  await da.roles.grant(admin, { email: "pat@example.com", role: "judge", editionId: "ed-a" });
  assert.ok((await grants()).some((g: (string | null)[]) => g[0] === "judge" && g[2] === "active"));
});
