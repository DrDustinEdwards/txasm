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

test("a grant needs an address with an account and a meeting that exists", async () => {
  await assert.rejects(
    da.roles.grant(admin, { email: " ", role: "reviewer", editionId: "ed-a" }),
    ValidationError,
  );
  await assert.rejects(
    da.roles.grant(admin, { email: "nobody@example.com", role: "reviewer", editionId: "ed-a" }),
    NotFoundError,
  );
  await assert.rejects(
    da.roles.grant(admin, { email: "reader@example.com", role: "reviewer", editionId: "ed-none" }),
    NotFoundError,
  );
  assert.deepEqual(await grants("u-reader"), []);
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
