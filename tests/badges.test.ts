import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError, ValidationError } from "../app/lib/data-access";
import { selectBadges, meetingDayStart, displayName } from "../app/lib/badge-select";
import { chosenFor, readBadgeForm } from "../app/lib/badge-print.server";
import { openTestData } from "./d1";

// The badge tool's data: the meeting's remembered stock and adjustment, the list, the codes the QR holds, and printed marks.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-b" }] } as Actor;
const otherChair: Actor = {
  userId: "u-chair2",
  grants: [{ role: "chair", editionId: "ed-o" }],
} as Actor;
const stranger: Actor = { userId: "u-x", grants: [] } as Actor;
const DAY = 86_400_000;

before(async () => {
  ({ mf, da } = await openTestData());
  const db = await mf.getD1Database("DB");
  const reg = (
    id: string,
    ed: string,
    cat: string,
    first: string,
    last: string,
    status: string,
    at: number,
  ) =>
    db
      .prepare(
        "INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, total_cents, status, created_at, updated_at) VALUES (?, ?, 'u-own', ?, ?, ?, ?, ?, 0, ?, ?, ?)",
      )
      .bind(
        id,
        ed,
        cat,
        cat === "rc-s" ? "Student" : "Faculty",
        first,
        last,
        `${id}@example.org`,
        status,
        at,
        at,
      );
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, name, created_at, updated_at) VALUES ('u-own', 'own@example.org', 'own', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-b', 'spring-2027', 'Spring Meeting', 'spring', 2027, 'registration_open', 1, 1), ('ed-o', 'fall-2027', 'Fall Meeting', 'fall', 2027, 'registration_open', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES ('rc-s', 'ed-b', 'attendance', 'Student', 0, 1), ('rc-f', 'ed-b', 'attendance', 'Faculty', 0, 1), ('rc-o', 'ed-o', 'attendance', 'Student', 0, 1)",
    ),
    reg("r-1", "ed-b", "rc-s", "Bea", "Bell", "active", 10 * DAY),
    reg("r-2", "ed-b", "rc-f", "Ann", "Alder", "active", 20 * DAY),
    reg("r-3", "ed-b", "rc-s", "Cal", "Cole", "canceled", 30 * DAY),
    reg("r-4", "ed-b", "rc-s", "Dee", "Dole", "active", 40 * DAY),
    reg("r-x", "ed-o", "rc-o", "Eve", "Elm", "active", 10 * DAY),
  ]);
});

after(async () => {
  await mf.dispose();
});

test("a meeting uses Avery 5390 with no adjustment until it chooses otherwise, and remembers what it chooses", async () => {
  assert.deepEqual(await da.badges.settings(chair, "ed-b"), {
    sheet: "avery-5390",
    offsetX: 0,
    offsetY: 0,
  });
  await da.badges.saveSettings(chair, "ed-b", { sheet: "avery-5392", offsetX: 7, offsetY: -3 });
  assert.deepEqual(await da.badges.settings(chair, "ed-b"), {
    sheet: "avery-5392",
    offsetX: 7,
    offsetY: -3,
  });
  await da.badges.saveSettings(chair, "ed-b", { sheet: "avery-5390", offsetX: 900, offsetY: 0 });
  assert.equal((await da.badges.settings(chair, "ed-b")).offsetX, 50);
  assert.deepEqual(await da.badges.settings(otherChair, "ed-o"), {
    sheet: "avery-5390",
    offsetX: 0,
    offsetY: 0,
  });
  await assert.rejects(
    da.badges.saveSettings(chair, "ed-b", { sheet: "avery-9999", offsetX: 0, offsetY: 0 }),
    ValidationError,
  );
});

test("only the meeting's registration team reads the list, the codes and the settings", async () => {
  for (const actor of [stranger, otherChair]) {
    await assert.rejects(da.badges.list(actor, "ed-b"), ForbiddenError);
    await assert.rejects(da.badges.settings(actor, "ed-b"), ForbiddenError);
    await assert.rejects(da.badges.codes(actor, "ed-b", ["r-1"]), ForbiddenError);
    await assert.rejects(da.badges.markPrinted(actor, "ed-b", ["r-1"]), ForbiddenError);
    await assert.rejects(
      da.badges.saveSettings(actor, "ed-b", { sheet: "avery-5390", offsetX: 0, offsetY: 0 }),
      ForbiddenError,
    );
  }
});

test("the list is the active registrations in surname order and writes nothing", async () => {
  const rows = await da.badges.list(chair, "ed-b");
  assert.deepEqual(rows.map(displayName), ["Ann Alder", "Bea Bell", "Dee Dole"]);
  assert.ok(rows.every((row) => row.printedAt === null));
  const db = await mf.getD1Database("DB");
  const codes = await db
    .prepare("SELECT COUNT(*) AS n FROM registration WHERE check_in_code IS NOT NULL")
    .first<{ n: number }>();
  assert.equal(codes?.n, 0);
});

test("codes are made once, only for the meeting's active registrations asked about", async () => {
  const first = await da.badges.codes(chair, "ed-b", ["r-1", "r-2", "r-3", "r-x"]);
  assert.deepEqual([...first.keys()].sort(), ["r-1", "r-2"]);
  for (const code of first.values()) assert.match(code, /^[2-9A-HJKMNP-Z]{10}$/);
  const again = await da.badges.codes(chair, "ed-b", ["r-1", "r-2"]);
  assert.deepEqual(
    [...again],
    [...first].filter(([id]) => id !== "r-3"),
  );
  const db = await mf.getD1Database("DB");
  const made = await db
    .prepare("SELECT COUNT(*) AS n FROM registration WHERE check_in_code IS NOT NULL")
    .first<{ n: number }>();
  assert.equal(made?.n, 2);
});

test("printing marks only the named registrations, and Not Yet Printed then leaves them out", async () => {
  await da.badges.markPrinted(chair, "ed-b", ["r-1", "r-3", "r-x"]);
  // A canceled registration has no badge to count as printed.
  const db = await mf.getD1Database("DB");
  const canceled = await db
    .prepare("SELECT badge_printed_at AS at FROM registration WHERE id = 'r-3'")
    .first<{ at: number | null }>();
  assert.equal(canceled?.at, null);
  const rows = await da.badges.list(chair, "ed-b");
  assert.deepEqual(
    rows.map((row) => [row.id, row.printedAt !== null]),
    [
      ["r-2", false],
      ["r-1", true],
      ["r-4", false],
    ],
  );
  const choice = { ids: [], typeIds: [], since: "" };
  assert.deepEqual(
    selectBadges(rows, { who: "unprinted", ...choice }).map((row) => row.id),
    ["r-2", "r-4"],
  );
  const other = await da.badges.list(otherChair, "ed-o");
  assert.equal(other[0]?.printedAt, null, "another meeting's registration is left alone");
});

test("the choices: everyone, chosen people, types, and registered since a day", async () => {
  const rows = await da.badges.list(chair, "ed-b");
  const none: { ids: string[]; typeIds: string[]; since: string } = {
    ids: [],
    typeIds: [],
    since: "",
  };
  const pick = (who: "all" | "people" | "types" | "since", over: Partial<typeof none> = {}) =>
    selectBadges(rows, { who, ...none, ...over }).map((row) => row.id);
  assert.deepEqual(pick("all"), ["r-2", "r-1", "r-4"]);
  assert.deepEqual(pick("people", { ids: ["r-4", "r-3", "nobody"] }), ["r-4"]);
  assert.deepEqual(pick("types", { typeIds: ["rc-s"] }), ["r-1", "r-4"]);
  assert.deepEqual(pick("types"), []);
  const day = new Date(15 * DAY).toISOString().slice(0, 10);
  assert.deepEqual(pick("since", { since: day }), ["r-2", "r-4"]);
  assert.deepEqual(pick("since", { since: "not a date" }), []);
  assert.equal(meetingDayStart("2027-03-13"), Date.parse("2027-03-13T06:00:00Z"));
  assert.equal(
    meetingDayStart("2027-07-14"),
    Date.parse("2027-07-14T05:00:00Z"),
    "midnight Central is six hours past UTC in winter and five in summer",
  );
});

test("the posted form is read safely: unknown stock, wild numbers and a start past the sheet", () => {
  const form = new FormData();
  form.set("intent", "badges");
  form.set("sheet", "nope");
  form.set("offsetX", "9999");
  form.set("offsetY", "-2");
  form.set("startSlot", "99");
  form.set("blanks", "-4");
  form.set("who", "people");
  form.append("ids", "r-1");
  const read = readBadgeForm(form);
  assert.equal(read.sheet.id, "avery-5390");
  assert.deepEqual(read.offset, { x: 50, y: -2 });
  assert.equal(read.startSlot, 8);
  assert.equal(read.blanks, 0);
  assert.equal(read.choice.who, "people");
  form.set("who", "everyone");
  assert.equal(readBadgeForm(form).choice.who, "all");
  const blank = new FormData();
  assert.equal(readBadgeForm(blank).startSlot, 1);
});

test("the count counts people and blanks across the sheets from the start slot", async () => {
  const rows = await da.badges.list(chair, "ed-b");
  const form = new FormData();
  form.set("who", "all");
  form.set("startSlot", "7");
  form.set("blanks", "2");
  const { chosen, total, sheets } = chosenFor(readBadgeForm(form), rows);
  assert.equal(chosen.length, 3);
  assert.equal(total, 5);
  assert.equal(sheets, 2);
});
