import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError, ValidationError } from "../app/lib/data-access";
import { membershipEnd } from "../app/lib/data-access/membership";
import { openTestData } from "./d1";

// Who served at a meeting and membership (migration 0051). Service rows are a record, edited by the meeting's chair;
// access is still granted by the roles layer. A paid or no-charge registration writes one membership row.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-a" }] } as Actor;
const other: Actor = { userId: "u-other", grants: [] } as Actor;
// Signed in with the address that is on file for a person: registering with it is proved.
const ana: Actor = { userId: "u-ana", grants: [] } as Actor;
// Next year by the real clock: some rules read the real time, so a fixed year would pass only until it came.
const YEAR = new Date().getUTCFullYear() + 1;
const ENDS = Date.UTC(YEAR, 3, 10);
const NOW = Date.UTC(YEAR, 1, 1);
let paidFee = "";
let freeFee = "";
let freeFeeB = "";

const one = async <T>(sql: string, ...binds: unknown[]) =>
  (await db
    .prepare(sql)
    .bind(...binds)
    .first()) as T;
const count = async (table: string, where = "1=1") =>
  (await one<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE ${where}`)).n;
const attendee = (email: string, categoryId: string, lastName = "Quillfeather") => ({
  categoryId,
  firstName: "Zed",
  lastName,
  email,
  institution: "Sample University",
  photoOk: true,
});

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 1, 1), ('u-chair', 'chair@example.com', 1, 1), ('u-other', 'other@example.com', 1, 1), ('u-ana', 'ana@example.com', 1, 1), ('u-rev', 'rev@example.com', 1, 1)",
    ),
    db.prepare(
      `INSERT INTO edition (id, slug, name, season, year, status, meeting_ends_at, created_at, updated_at) VALUES ('ed-a', 'spring-2027', 'Sample meeting', 'spring', 2027, 'registration_open', ${ENDS}, 1, 1), ('ed-b', 'fall-2027', 'Later meeting', 'fall', 2027, 'registration_open', NULL, 1, 1)`,
    ),
    db.prepare(
      "INSERT INTO person (id, display_name, created_at, updated_at) VALUES ('p-known', 'Ana Qknown', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO person_email (id, person_id, email, created_at) VALUES ('pe-1', 'p-known', 'ana@example.com', 1)",
    ),
  ]);
  const fee = (editionId: string, label: string, amountCents: number) =>
    da.registrationCategories.create(admin, editionId, { kind: "attendance", label, amountCents });
  paidFee = (await fee("ed-a", "Faculty", 13000)).id;
  freeFee = (await fee("ed-a", "Volunteer", 0)).id;
  freeFeeB = (await fee("ed-b", "Volunteer", 0)).id;
});

after(() => mf.dispose());

test("a meeting's chair adds, edits and removes who served; nobody else may", async () => {
  const input = { role: "moderator" as const, name: "Pat Qwerty", note: "Session 2" };
  await assert.rejects(da.meetingRoles.create(other, "ed-a", input), ForbiddenError);
  await assert.rejects(da.meetingRoles.create(chair, "ed-b", input), ForbiddenError);
  await assert.rejects(da.meetingRoles.listForEdition(other, "ed-a"), ForbiddenError);
  await assert.rejects(
    da.meetingRoles.create(chair, "ed-a", { ...input, name: " " }),
    ValidationError,
  );
  await assert.rejects(
    da.meetingRoles.create(chair, "ed-a", { ...input, role: "boss" as never }),
    ValidationError,
  );
  await assert.rejects(
    da.meetingRoles.create(chair, "ed-a", { ...input, email: "not an email" }),
    ValidationError,
  );

  const row = await da.meetingRoles.create(chair, "ed-a", input);
  // One person can hold several roles at one meeting.
  await da.meetingRoles.create(chair, "ed-a", { ...input, role: "organizer" });
  const listed = await da.meetingRoles.listForEdition(chair, "ed-a");
  assert.deepEqual(
    listed.map((r) => r.role),
    ["organizer", "moderator"],
  );

  await assert.rejects(da.meetingRoles.update(other, row.id, input), ForbiddenError);
  const edited = await da.meetingRoles.update(chair, row.id, { ...input, note: "Session 3" });
  assert.equal(edited.note, "Session 3");
  await assert.rejects(da.meetingRoles.remove(other, row.id), ForbiddenError);
  await da.meetingRoles.remove(chair, row.id);
  assert.equal((await da.meetingRoles.listForEdition(chair, "ed-a")).length, 1);
});

test("an email on file links the row to its person; other rows wait for name matching", async () => {
  const known = await da.meetingRoles.create(chair, "ed-a", {
    role: "speaker",
    name: "Dr. Ana Qknown",
    email: " Ana@Example.com ",
  });
  assert.equal(known.personId, "p-known");
  assert.equal(known.email, "ana@example.com");
  assert.equal(known.name, "Dr. Ana Qknown");

  const unknown = await da.meetingRoles.create(chair, "ed-a", {
    role: "local_host",
    name: "Sam Qhost",
    institution: "Rice University",
    email: "sam@example.com",
  });
  assert.equal(unknown.personId, null);

  // The existing matching pass picks the unlinked row up by name, and the address then goes on file.
  await da.people.linkOfficersAndAwardees(admin);
  const linked = (await da.meetingRoles.listForEdition(chair, "ed-a")).find(
    (r) => r.id === unknown.id,
  );
  assert.ok(linked?.personId);
  // A chair's rows carry no account id, whatever is stored.
  await db
    .prepare("UPDATE meeting_role SET granted_user_id = 'u-x' WHERE id = ?")
    .bind(unknown.id)
    .run();
  const [mine, admins] = await Promise.all(
    [chair, admin].map(async (who) =>
      (await da.meetingRoles.listForEdition(who, "ed-a")).find((r) => r.id === unknown.id),
    ),
  );
  assert.deepEqual([mine?.grantedUserId, admins?.grantedUserId], [null, "u-x"]);
  await da.people.collectEmails(
    admin,
    (await da.people.collectEmails(admin)).waiting.map((w) => `${w.personId}:${w.email}`),
  );
  assert.equal(await count("person_email", "email = 'sam@example.com'"), 1);

  // The link holds while the name reads the same, and goes when the row becomes someone else.
  const same = await da.meetingRoles.update(chair, unknown.id, {
    role: "local_host",
    name: "Sam Qhost",
  });
  assert.equal(same.personId, linked.personId);
  const renamed = await da.meetingRoles.update(chair, unknown.id, {
    role: "local_host",
    name: "Lee Qother",
  });
  assert.equal(renamed.personId, null);

  const record = await da.people.recordForEmail("ana@example.com");
  assert.deepEqual(
    record?.roles.map((r) => [r.role, r.meeting]),
    [["speaker", "Sample meeting"]],
  );
});

test("the access button goes through the roles layer, and only for an admin", async () => {
  const make = (role: "reviewer" | "program_chair" | "judge" | "moderator", email?: string) =>
    da.meetingRoles.create(chair, "ed-a", { role, name: `Q ${role} ${email ?? ""}`, email });
  const reviewer = await make("reviewer", "rev@example.com");
  const stranger = await make("reviewer", "nobody@example.com");
  const noEmail = await make("program_chair");
  const judge = await make("judge", "rev@example.com");
  const moderator = await make("moderator", "rev@example.com");

  const state = async (id: string, as = admin) =>
    (await da.meetingRoles.listForEdition(as, "ed-a")).find((r) => r.id === id)?.access;
  assert.deepEqual(await state(reviewer.id), { grant: "reviewer", state: "off" });
  assert.deepEqual(await state(stranger.id), { grant: "reviewer", state: "off" });
  assert.deepEqual(await state(noEmail.id), { grant: "chair", state: "noEmail" });
  assert.deepEqual(await state(judge.id), { grant: "judge", state: "off" });
  // A moderator's role carries no access.
  assert.deepEqual(await state(moderator.id), { grant: null, state: null });
  // A chair is not told who has an account or a grant.
  assert.deepEqual(await state(reviewer.id, chair), { grant: null, state: null });

  await assert.rejects(da.meetingRoles.setAccess(chair, reviewer.id, true), ForbiddenError);
  await assert.rejects(da.meetingRoles.setAccess(admin, moderator.id, true), ValidationError);
  await assert.rejects(da.meetingRoles.setAccess(admin, noEmail.id, true), ValidationError);
  // Someone who has not signed in can be given it: the account of their address is made.
  await da.meetingRoles.setAccess(admin, stranger.id, true);
  assert.deepEqual(await state(stranger.id), { grant: "reviewer", state: "on" });
  await da.meetingRoles.setAccess(admin, stranger.id, false);

  await assert.rejects(
    da.meetingRoles.setAccess(admin, reviewer.id, true, {
      email: "old@example.com",
      role: "reviewer",
    }),
    /changed since the page opened/,
  );
  await da.meetingRoles.setAccess(admin, reviewer.id, true);
  const grants = await da.roles.listForEdition(admin, "ed-a");
  assert.deepEqual(
    grants.map((g) => [g.userId, g.role]),
    [["u-rev", "reviewer"]],
  );
  assert.deepEqual(await state(reviewer.id), { grant: "reviewer", state: "on" });

  await da.meetingRoles.setAccess(admin, reviewer.id, false);
  assert.equal((await da.roles.listForEdition(admin, "ed-a")).length, 0);
  // Taking access away leaves the record of service.
  assert.equal((await state(reviewer.id))?.state, "off");
});

test("changing a row's address or role ends the access it gave, and only an admin may", async () => {
  await db
    .prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-rev2', 'rev2@example.com', 1, 1), ('u-rev3', 'rev3@example.com', 1, 1)",
    )
    .run();
  const input = { role: "reviewer", name: "Q Moving", email: "rev2@example.com" } as const;
  const row = await da.meetingRoles.create(chair, "ed-a", input);
  const held = async () =>
    (await da.roles.listForEdition(admin, "ed-a")).map((g) => `${g.userId} ${g.role}`);
  await da.meetingRoles.setAccess(admin, row.id, true);
  for (const change of [{ email: "rev3@example.com" }, { role: "judge" as const }]) {
    await assert.rejects(
      da.meetingRoles.update(chair, row.id, { ...input, ...change }),
      ValidationError,
    );
  }
  // Other fields are the chair's, and leave the access on.
  await da.meetingRoles.update(chair, row.id, { ...input, note: "kept" });
  assert.deepEqual(await held(), ["u-rev2 reviewer"]);

  // A new address: the first account loses it, and the row can give it to the second.
  await da.meetingRoles.update(admin, row.id, { ...input, email: "rev3@example.com" });
  assert.deepEqual(await held(), []);
  await da.meetingRoles.setAccess(admin, row.id, true);
  assert.deepEqual(await held(), ["u-rev3 reviewer"]);

  // Another role: reviewing ends, and judging is given only when switched on.
  const judge = { ...input, role: "judge" as const, email: "rev3@example.com" };
  await da.meetingRoles.update(admin, row.id, judge);
  assert.deepEqual(await held(), []);
  await da.meetingRoles.setAccess(admin, row.id, true);
  assert.deepEqual(await held(), ["u-rev3 judge"]);
  await assert.rejects(da.meetingRoles.remove(chair, row.id), ValidationError);
  await da.meetingRoles.remove(admin, row.id);
  assert.deepEqual(await held(), []);
});

test("paying writes one membership and a person; a refund or a cancellation removes it", async () => {
  const { id } = await da.registrations.register(
    other,
    "ed-a",
    attendee("zed@example.com", paidFee),
    NOW,
  );
  assert.equal(await count("membership"), 0);
  assert.equal(await count("person_email", "email = 'zed@example.com'"), 0);

  await da.registrations.markPaid(admin, id, { method: "check" });
  const row = await one<{ person_id: string; starts_at: number; ends_at: number; kind: string }>(
    "SELECT * FROM membership WHERE registration_id = ?",
    id,
  );
  assert.equal(row.kind, "registration");
  assert.equal(row.starts_at, NOW);
  // One year after the meeting ends.
  assert.equal(row.ends_at, Date.UTC(YEAR + 1, 3, 10));
  const person = await one<{ display_name: string; institution: string; family_name: string }>(
    "SELECT p.* FROM person p JOIN person_email e ON e.person_id = p.id WHERE e.email = 'zed@example.com'",
  );
  assert.equal(person.display_name, "Zed Quillfeather");
  assert.equal(person.family_name, "Quillfeather");
  assert.equal(person.institution, "Sample University");
  const reg = await one<{ person_id: string }>(
    "SELECT person_id FROM registration WHERE id = ?",
    id,
  );
  assert.equal(reg.person_id, row.person_id);

  // A second payment is refused, since nothing is owed: still one row and one person.
  await assert.rejects(
    da.registrations.markPaid(admin, id, { method: "invoice" }),
    /Nothing is owed/,
  );
  assert.equal(await count("membership"), 1);
  assert.equal(await count("person", "display_name = 'Zed Quillfeather'"), 1);

  await da.registrations.setPayment(admin, id, "refunded");
  assert.equal(await count("membership"), 0);
  await da.registrations.setPayment(admin, id, "unpaid");
  await da.registrations.markPaid(admin, id, { method: "check" });
  assert.equal(await count("membership"), 1);
  await da.registrations.setStatus(admin, id, "canceled");
  assert.equal(await count("membership"), 0);
  await da.registrations.setStatus(admin, id, "active");
  assert.equal(await count("membership"), 1);
  await da.registrations.setPayment(admin, id, "unpaid");
  assert.equal(await count("membership"), 0);
  await da.registrations.setPayment(admin, id, "waived");
  assert.equal(await count("membership"), 1);
  assert.equal(await count("person", "display_name = 'Zed Quillfeather'"), 1);

  const record = await da.people.recordForEmail("zed@example.com");
  assert.equal(record?.membership?.current, true);
  assert.equal(record?.membership?.meeting, "Sample meeting");
});

test("a no-charge registration is a membership at once, for the person already on file", async () => {
  const people = await count("person");
  const { id } = await da.registrations.register(
    ana,
    "ed-b",
    attendee("ana@example.com", freeFeeB, "Qknown"),
    NOW,
  );
  const row = await one<{ person_id: string; ends_at: number }>(
    "SELECT * FROM membership WHERE registration_id = ?",
    id,
  );
  assert.equal(row.person_id, "p-known");
  assert.equal(await count("person"), people);
  // No end date on the meeting: one year after registering.
  assert.equal(row.ends_at, Date.UTC(YEAR + 1, 1, 1));
  assert.equal(membershipEnd(new Date(NOW), null).getTime(), Date.UTC(YEAR + 1, 1, 1));

  await da.registrations.cancelMine(ana, id, NOW);
  assert.equal(await count("membership", `registration_id = '${id}'`), 0);
  // Registering again takes the canceled row over and the membership comes back, once.
  await da.registrations.register(ana, "ed-b", attendee("ana@example.com", freeFeeB), NOW);
  assert.equal(await count("membership", `registration_id = '${id}'`), 1);
});

test("the members list is the admin's: one line per person, current or lapsed", async () => {
  await assert.rejects(da.memberships.list(chair), ForbiddenError);
  await assert.rejects(da.memberships.rebuild(chair), ForbiddenError);
  // Ana gets a second membership through the other meeting.
  await da.registrations.register(ana, "ed-a", attendee("ana@example.com", freeFee), NOW);

  const current = await da.memberships.list(admin, {}, NOW);
  assert.deepEqual(
    current.map((m) => [m.name, m.email, m.kind, m.meeting]),
    [
      ["Ana Qknown", "ana@example.com", "registration", "Sample meeting"],
      ["Zed Quillfeather", "zed@example.com", "registration", "Sample meeting"],
    ],
  );
  assert.equal(current[1].institution, "Sample University");
  assert.equal(current[0].endsAt.getTime(), Date.UTC(YEAR + 1, 3, 10));
  assert.deepEqual(await da.memberships.list(admin, { lapsed: true }, NOW), []);

  const later = Date.UTC(YEAR + 1, 5, 1);
  assert.deepEqual(await da.memberships.list(admin, {}, later), []);
  assert.equal((await da.memberships.list(admin, { lapsed: true }, later)).length, 2);
});

test("rebuilding from registrations gives the same rows however often it runs", async () => {
  // Two paid registrations from before memberships existed, under one address nobody has on file.
  await db.batch(
    ["ed-a", "ed-b"].map((ed, i) =>
      db.prepare(
        `INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, total_cents, payment_status, created_at, updated_at) VALUES ('old-${i}', '${ed}', 'u-other', '${ed === "ed-a" ? paidFee : freeFeeB}', 'Faculty', 'Old', 'Qtimer', 'old@example.com', 100, 'paid', ${NOW}, ${NOW})`,
      ),
    ),
  );
  const snapshot = async () =>
    (
      await db
        .prepare(
          "SELECT person_id, registration_id, starts_at, ends_at FROM membership ORDER BY registration_id",
        )
        .all()
    ).results as { person_id: string; registration_id: string }[];
  const before = await snapshot();

  const first = await da.memberships.rebuild(admin);
  assert.equal(first.peopleCreated, 1);
  assert.equal(first.written, before.length + 2);
  assert.equal(await count("person", "display_name = 'Old Qtimer'"), 1);
  const rebuilt = await snapshot();
  assert.equal(new Set(rebuilt.map((r) => r.person_id)).size, 3);
  assert.deepEqual(
    rebuilt.filter((r) => !String(r.registration_id).startsWith("old-")),
    before,
  );

  const people = await count("person");
  const second = await da.memberships.rebuild(admin);
  assert.deepEqual(second, { written: first.written, peopleCreated: 0 });
  assert.deepEqual(await snapshot(), rebuilt);
  assert.equal(await count("person"), people);

  // A registration that no longer earns membership loses its row on the next run.
  await db.prepare("UPDATE registration SET payment_status = 'refunded' WHERE id = 'old-0'").run();
  await da.memberships.rebuild(admin);
  assert.equal(await count("membership", "registration_id = 'old-0'"), 0);
});

test("merging two people moves their service and membership to the one kept", async () => {
  const before = await count("membership", "person_id = 'p-known'");
  const loser = await one<{ person_id: string }>(
    "SELECT person_id FROM person_email WHERE email = 'zed@example.com'",
  );
  await da.people.merge(admin, "p-known", loser.person_id);
  assert.equal(await count("membership", "person_id = 'p-known'"), before + 1);
  assert.equal(await count("membership", `person_id = '${loser.person_id}'`), 0);

  // Splitting hands back the registration printed with the loser's own name, and the membership it carries.
  await da.people.split(admin, loser.person_id);
  const zed = await one<{ person_id: string; id: string }>(
    "SELECT id, person_id FROM registration WHERE email = 'zed@example.com'",
  );
  assert.equal(zed.person_id, loser.person_id);
  assert.equal(
    await count("membership", `registration_id = '${zed.id}' AND person_id = '${loser.person_id}'`),
    1,
  );
});

test("removing a row that holds access takes the access with it, and only an admin may", async () => {
  await db
    .prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-gone', 'gone@example.com', 1, 1)",
    )
    .run();
  const row = await da.meetingRoles.create(chair, "ed-a", {
    role: "reviewer",
    name: "Q Leaving",
    email: "gone@example.com",
  });
  await da.meetingRoles.setAccess(admin, row.id, true);
  const holders = async () => (await da.roles.listForEdition(admin, "ed-a")).map((g) => g.userId);
  assert.ok((await holders()).includes("u-gone"));

  // A chair cannot drop the row and leave the account's access with nothing that shows it.
  await assert.rejects(da.meetingRoles.remove(chair, row.id), ValidationError);
  assert.ok((await holders()).includes("u-gone"));

  await da.meetingRoles.remove(admin, row.id);
  assert.ok(!(await holders()).includes("u-gone"));
  const left = await db.prepare("SELECT id FROM meeting_role WHERE id = ?").bind(row.id).first();
  assert.equal(left, null);

  // A row that carries no access is the chair's to remove.
  const plain = await da.meetingRoles.create(chair, "ed-a", { role: "moderator", name: "Q Plain" });
  await da.meetingRoles.remove(chair, plain.id);
});
