import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError, NotFoundError } from "../app/lib/data-access";
import { codeFrom, newCheckInCode } from "../app/lib/data-access/check-in";
import { checkInQr } from "../app/lib/check-in-qr.server";
import { openTestData } from "./d1";

// The check-in code of a registration: made on first look, found by the desk by scan or by typing, chair only.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-c" }] } as Actor;
const stranger: Actor = { userId: "u-x", grants: [] } as Actor;
const owner: Actor = { userId: "u-own", grants: [] } as Actor;

before(async () => {
  ({ mf, da } = await openTestData());
  const db = await mf.getD1Database("DB");
  const user = (id: string, email: string) =>
    db
      .prepare("INSERT INTO user (id, email, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
      .bind(id, email, id);
  const reg = (id: string, first: string, last: string, status: string) =>
    db
      .prepare(
        "INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, total_cents, status, checked_in_at, created_at, updated_at) VALUES (?, 'ed-c', 'u-own', 'rc', 'Student', ?, ?, ?, 0, ?, NULL, 1, 1)",
      )
      .bind(id, first, last, `${first.toLowerCase()}@example.com`, status);
  await db.batch([
    user("u-chair", "chair@example.com"),
    user("u-x", "x@example.com"),
    user("u-own", "own@example.com"),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-c', 'spring-2027', 'Sample meeting', 'spring', 2027, 'registration_open', 1, 1), ('ed-d', 'fall-2027', 'Other meeting', 'fall', 2027, 'registration_open', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES ('rc', 'ed-c', 'attendance', 'Student', 0, 1)",
    ),
    reg("r-1", "Ann", "Alder", "active"),
    reg("r-2", "Bea", "Bell", "active"),
    reg("r-3", "Cal", "Cole", "canceled"),
  ]);
});

after(async () => {
  await mf.dispose();
});

test("a code is ten characters without look-alikes, and differs each time", () => {
  const codes = new Set(Array.from({ length: 50 }, newCheckInCode));
  assert.equal(codes.size, 50);
  for (const code of codes) assert.match(code, /^[2-9A-HJKMNP-Z]{10}$/);
});

test("a typed code, a spaced code or a scanned address all give the code", () => {
  assert.equal(codeFrom("abcd2-3456 7"), "ABCD234567");
  assert.equal(codeFrom(" abcde-fghjk "), "ABCDEFGHJK");
  assert.equal(
    codeFrom("https://x.example/admin/editions/e/check-in?code=abcdefghjk"),
    "ABCDEFGHJK",
  );
  assert.equal(codeFrom("https://x.example/check-in"), null);
  assert.equal(codeFrom("O0I1L"), null);
});

test("the QR holds the desk address with the code", () => {
  const qr = checkInQr("https://example.org", "ed-c", "ABCDEFGHJK");
  assert.equal(qr.url, "https://example.org/admin/editions/ed-c/check-in?code=ABCDEFGHJK");
  assert.ok(qr.modules.length > 20 && qr.modules.length === qr.modules[0].length);
});

test("the account's active registrations get a code once, and keep it", async () => {
  const first = await da.checkIn.mine(owner, "ed-c");
  assert.deepEqual(first.map((row) => row.id).sort(), ["r-1", "r-2"]);
  const codes = first.map((row) => row.checkInCode);
  assert.equal(new Set(codes).size, 2);
  const again = await da.checkIn.mine(owner);
  assert.deepEqual(again.map((row) => row.checkInCode).sort(), [...codes].sort());
  assert.deepEqual(await da.checkIn.mine(stranger), []);
});

test("the desk finds a registration by its code, and only this meeting's chair can", async () => {
  const [row] = await da.checkIn.mine(owner, "ed-c");
  const found = await da.checkIn.byCode(chair, "ed-c", row.checkInCode.toLowerCase());
  assert.equal(found.id, row.id);
  await assert.rejects(da.checkIn.byCode(chair, "ed-c", "ZZZZZZZZZZ"), NotFoundError);
  await assert.rejects(da.checkIn.byCode(chair, "ed-c", "not a code"), NotFoundError);
  await assert.rejects(da.checkIn.byCode(stranger, "ed-c", row.checkInCode), ForbiddenError);
  await assert.rejects(da.checkIn.byCode(chair, "ed-d", row.checkInCode), ForbiddenError);
});

test("a code from another meeting is not found at this desk", async () => {
  const other: Actor = {
    userId: "u-chair",
    grants: [{ role: "chair", editionId: "ed-d" }],
  } as Actor;
  const [row] = await da.checkIn.mine(owner, "ed-c");
  await assert.rejects(da.checkIn.byCode(other, "ed-d", row.checkInCode), NotFoundError);
});

test("search finds by name, address or badge, needs two letters, and is the chair's", async () => {
  assert.deepEqual(
    (await da.checkIn.search(chair, "ed-c", "bel")).map((r) => r.id),
    ["r-2"],
  );
  assert.deepEqual(
    (await da.checkIn.search(chair, "ed-c", "ann@")).map((r) => r.id),
    ["r-1"],
  );
  for (const fullName of ["Bea Bell", "bell, bea", " be  bel "])
    assert.deepEqual(
      (await da.checkIn.search(chair, "ed-c", fullName)).map((r) => r.id),
      ["r-2"],
      fullName,
    );
  assert.deepEqual(await da.checkIn.search(chair, "ed-c", "ann bell"), []);
  const canceled = await da.checkIn.search(chair, "ed-c", "cole");
  assert.equal(canceled[0].status, "canceled");
  assert.deepEqual(await da.checkIn.search(chair, "ed-c", "a"), []);
  await assert.rejects(da.checkIn.search(stranger, "ed-c", "bell"), ForbiddenError);
});

test("the count is of active registrations, and is the chair's", async () => {
  assert.deepEqual(await da.checkIn.counts(chair, "ed-c"), { active: 2, here: 0 });
  await assert.rejects(da.checkIn.counts(stranger, "ed-c"), ForbiddenError);
});

test("the meetings an account registered for are read without making any check-in code", async () => {
  const db = await mf.getD1Database("DB");
  await db.prepare("UPDATE registration SET check_in_code = NULL").run();
  assert.deepEqual(await da.checkIn.editionIds(owner), ["ed-c"]);
  assert.deepEqual(await da.checkIn.editionIds(stranger), []);
  const made = await db
    .prepare("SELECT COUNT(*) AS n FROM registration WHERE check_in_code IS NOT NULL")
    .first<{ n: number }>();
  assert.equal(made?.n, 0);
});
