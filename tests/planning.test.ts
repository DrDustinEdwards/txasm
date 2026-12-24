import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  FieldErrors,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import {
  addDays,
  bySection,
  countViews,
  daysBetween,
  isDay,
  lineExpected,
  marginPercent,
  PLAN_PAGES,
  PLAN_PARTS,
  registrationIncome,
  sumLines,
} from "../app/lib/planning";
import { checklistFor, commonLines } from "../app/lib/planning-checklist";
import type { Invitation } from "../app/lib/vocab";
import { fileState } from "capsomer/behavior/generated-file";
import { insertUser, openTestData } from "./d1";

// A meeting's plan: who may open it, the checklist's dates, and copying a plan to the next meeting.
// A scenario: the cases run in order on one database, so run the file whole.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
const chair = { userId: "u", grants: [{ role: "chair", editionId: "fall" }] } as Actor;
const admin = { userId: "u", grants: [{ role: "admin", editionId: null }] } as Actor;
const officer = (area: string) => ({ userId: "u", grants: [], areas: [area] }) as unknown as Actor;

const FALL = Date.parse("2026-10-16T14:00:00Z");
const SPRING = Date.parse("2027-04-02T14:00:00Z");
const task = {
  area: "venue",
  title: "Tour the venue",
  owner: "Sample Person",
  dueOn: "2026-10-01",
  page: null,
  note: null,
  steps: [],
};
const line = {
  kind: "expense",
  section: null,
  label: "Lunch",
  quantity: null,
  unitCents: 1450,
  taxed: true,
  actualCents: null,
  note: null,
};

/** A room, contact, or meal with nothing typed but what a case adds. */
const BLANK = {
  usedOn: null,
  startsAt: null,
  endsAt: null,
  purpose: null,
  organization: null,
  email: null,
  phone: null,
  servedOn: null,
  servedAt: null,
  headcount: null,
  caterer: null,
  note: null,
};

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  await insertUser(db, "u").run();
  const meeting = (id: string, season: string, year: number, start: number | null) =>
    db
      .prepare(
        "INSERT INTO edition (id, slug, name, season, year, status, meeting_starts_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'draft', ?, 1, 1)",
      )
      .bind(id, `${season}-${year}`, `${year} ${season}`, season, year, start);
  await db.batch([
    meeting("fall", "fall", 2026, FALL),
    meeting("spring", "spring", 2027, SPRING),
    meeting("undated", "fall", 2027, null),
    meeting("stale", "spring", 2028, null),
  ]);
});
after(() => mf.dispose());

test("days are calendar days, and views count each open task by its due day", () => {
  assert.equal(addDays("2027-03-10", 10), "2027-03-20"); // across the change to daylight saving time
  assert.equal(daysBetween("2026-10-16", "2027-04-02"), 168);
  assert.equal(isDay("2027-02-28"), true);
  for (const bad of ["2027-02-30", "2027-13-01", "4/2/2027", ""]) assert.equal(isDay(bad), false);
  const due = (dueOn: string | null, doneAt: Date | null = null) => ({ dueOn, doneAt });
  assert.deepEqual(
    countViews(
      [
        due("2027-01-01"),
        due("2027-01-02"),
        due("2027-02-01"),
        due("2027-02-02"),
        due(null),
        due("2026-01-01", new Date()),
      ],
      "2027-01-02",
    ),
    { all: 6, todo: 5, overdue: 1, soon: 2, done: 1 },
  );
});

test("the checklist is due by the meeting's own dates, and by its start where it has none", () => {
  const none = {
    registrationOpensAt: null,
    registrationClosesAt: null,
    submissionOpensAt: null,
    submissionDeadline: null,
    reviewDeadline: null,
    meetingStartsAt: new Date(SPRING),
    meetingEndsAt: new Date("2027-04-03T18:00:00Z"),
  };
  const dueOf = (dates: typeof none | object, title: string) =>
    checklistFor({ ...none, ...dates })?.find((t) => t.title === title)?.dueOn;
  assert.equal(dueOf({}, "Close abstract submission"), addDays("2027-04-02", -45));
  // 11:59 PM Central on February 1 is February 2 in UTC; the day is the Central one.
  const deadline = { submissionDeadline: new Date("2027-02-02T05:59:00Z") };
  assert.equal(dueOf(deadline, "Close abstract submission"), "2027-02-01");
  assert.equal(dueOf(deadline, "Assign reviewers"), "2027-02-03");
  assert.equal(dueOf({}, "Record who served"), "2027-04-17");
  assert.equal(checklistFor({ ...none, meetingStartsAt: null }), null);
  const pages = new Set(PLAN_PAGES.map((page) => page.id));
  for (const { title, page } of checklistFor(none)!) {
    assert.ok(page === null || pages.has(page), `${title} links to a page that exists`);
  }
});

test("everyone who may open the meeting's page may plan it, and no one else", async () => {
  for (const who of [chair, admin, officer("meetings"), officer("registrations")]) {
    assert.deepEqual(await da.planning.tasks(who, "fall"), []);
  }
  // Every method there is, so one added later is held to it too. Each may refuse before it reads its other arguments.
  const calls = Object.entries(da.planning) as [string, (...args: unknown[]) => Promise<unknown>][];
  const steps: Record<string, unknown[]> = {
    saveTask: [null, task],
    saveLine: [null, line],
    savePricing: [{ people: 1, registrationCents: null, taxBps: null }],
    saveVenueNotes: [{ arrival: null, equipment: null, contract: null }],
    saveRoom: [null, { ...BLANK, room: "Hall A" }],
    saveLink: [null, { label: "Schedule", url: "https://example.com" }],
    saveContact: [null, { ...BLANK, role: "Food", name: "Sample Caterer" }],
    saveMeal: [null, { ...BLANK, name: "Lunch" }],
    setStepDone: ["none", { at: 0, title: "Call" }, true],
    setDone: ["none", true],
    copyFrom: ["spring", ["tasks"], false],
  };
  assert.ok(calls.length >= 25);
  for (const who of [officer("awards"), { userId: "u", grants: [] } as Actor]) {
    for (const [name, call] of calls) {
      await assert.rejects(call(who, "fall", ...(steps[name] ?? ["none"])), ForbiddenError, name);
    }
  }
  await assert.rejects(da.planning.tasks(chair, "spring"), ForbiddenError);
});

test("the checklist loads once, even when two people press it together", async () => {
  await assert.rejects(da.planning.loadChecklist(admin, "undated"), ValidationError);
  const tries = await Promise.allSettled([
    da.planning.loadChecklist(chair, "fall"),
    da.planning.loadChecklist(chair, "fall"),
  ]);
  assert.deepEqual(tries.map((t) => t.status).sort(), ["fulfilled", "rejected"]);
  const tasks = await da.planning.tasks(chair, "fall");
  assert.ok(tasks.length > 30);
  assert.ok(tasks.some((t) => t.steps?.length));
  assert.equal(new Set(tasks.map((t) => `${t.area} ${t.title}`)).size, tasks.length);
  assert.ok(tasks.every((t) => t.dueOn && isDay(t.dueOn) && !t.doneAt && t.createdAt));
});

test("a row is changed only through its own meeting, and a bad value is refused", async () => {
  const [first] = await da.planning.tasks(chair, "fall");
  await da.planning.saveTask(chair, "fall", first!.id, task);
  await da.planning.setDone(chair, "fall", first!.id, true);
  const saved = (await da.planning.tasks(chair, "fall")).find((t) => t.id === first!.id)!;
  assert.equal(saved.title, "Tour the venue");
  assert.ok(saved.doneAt);

  // An admin may write to both meetings, but not to one meeting's row by the other's address.
  await assert.rejects(da.planning.setDone(admin, "spring", first!.id, false), NotFoundError);
  await assert.rejects(da.planning.saveTask(admin, "spring", first!.id, task), NotFoundError);
  await da.planning.removeTask(admin, "spring", first!.id);
  assert.ok((await da.planning.tasks(chair, "fall")).some((t) => t.id === first!.id));

  const save = (patch: object) => da.planning.saveTask(chair, "fall", null, { ...task, ...patch });
  await assert.rejects(save({ title: "  " }), ValidationError);
  await assert.rejects(save({ area: "nowhere" }), ValidationError);
  await assert.rejects(save({ page: "nowhere" }), ValidationError);
  await assert.rejects(save({ dueOn: "2027-02-30" }), ValidationError);
  await assert.rejects(
    da.planning.saveLine(chair, "fall", null, { ...line, unitCents: -1 }),
    ValidationError,
  );
  await assert.rejects(
    da.planning.saveLine(chair, "fall", null, { ...line, quantity: 1.5 }),
    ValidationError,
  );
  const link = { label: "Volunteer schedule", url: "javascript:alert(1)" };
  await assert.rejects(da.planning.saveLink(chair, "fall", null, link), /http:\/\/ or https:\/\//);
  const room = { room: "Hall A", usedOn: null, purpose: null, note: null };
  await assert.rejects(
    da.planning.saveRoom(chair, "fall", null, { ...room, startsAt: "15:00", endsAt: "08:00" }),
    ValidationError,
  );
  const pricing = { people: 0, registrationCents: null, taxBps: null };
  await assert.rejects(da.planning.savePricing(chair, "fall", pricing), ValidationError);
  const meal = { name: "Lunch", servedOn: null, servedAt: null, caterer: null, note: null };
  await assert.rejects(
    da.planning.saveMeal(chair, "fall", null, { ...meal, headcount: 1.5 }),
    ValidationError,
  );
  await assert.rejects(
    da.planning.saveMeal(chair, "fall", null, { ...meal, headcount: 2, servedAt: "25:00" }),
    ValidationError,
  );
});

test("text that is too long is refused on its field, never cut", async () => {
  const onField = (id: string) => (error: unknown) =>
    error instanceof FieldErrors && error.fields.length === 1 && error.fields[0]!.id === id;
  const save = (patch: object) => da.planning.saveTask(chair, "fall", null, { ...task, ...patch });
  await assert.rejects(save({ note: "n".repeat(2001) }), onField("note"));
  await assert.rejects(save({ owner: "n".repeat(201) }), onField("owner"));
  await assert.rejects(save({ steps: ["n".repeat(201)] }), onField("steps"));
  await assert.rejects(save({ steps: Array(21).fill("Call") }), onField("steps"));
  const contact = { ...BLANK, role: "Food", name: "Sample Caterer", phone: "5".repeat(41) };
  await assert.rejects(da.planning.saveContact(chair, "fall", null, contact), onField("phone"));
  // The browser counts a line break as one character; a form sent without script sends two.
  const contract = `${"n".repeat(999)}\r\n${"n".repeat(1000)}`;
  const notes = { arrival: null, equipment: null, contract };
  await da.planning.saveVenueNotes(chair, "fall", notes);
  assert.equal((await da.planning.venue(chair, "fall")).notes.contract?.length, 2000);
  await assert.rejects(
    da.planning.saveVenueNotes(chair, "fall", { ...notes, contract: `${contract}n` }),
    onField("contract"),
  );
});

test("a budget is priced for a number of people, with tax only on the taxed lines", () => {
  const lines = [
    line, // one for each person
    { ...line, quantity: 3, unitCents: 2000 },
    { ...line, quantity: 1, unitCents: 50_000, taxed: false, actualCents: 48_000 },
    { ...line, unitCents: null },
  ];
  assert.equal(lineExpected(line, 100), 145_000);
  assert.equal(lineExpected(line, null), null);
  assert.deepEqual(sumLines(lines, 100, 825), {
    subtotal: 201_000,
    tax: 12_458, // 8.25% of $1,510, to the cent
    expected: 213_458,
    actual: 48_000,
  });
  assert.equal(marginPercent(250_000, 213_458), 15);
  assert.equal(marginPercent(0, 100), null);
  const under = (section: string | null) => ({ section });
  assert.deepEqual(
    bySection([under("Friday"), under(null), under("Friday")]).map((g) => [
      g.section,
      g.lines.length,
    ]),
    [
      [null, 1],
      ["Friday", 2],
    ],
  );
  const headings = new Set(
    commonLines(new Date(SPRING), new Date("2027-04-03T18:00:00Z")).map((own) => own.section),
  );
  assert.deepEqual([...headings], [null, "Friday Catering", "Saturday Catering", "Purchases"]);
});

test("a step is ticked in place, and keeps its tick when the task is saved again", async () => {
  const steps = ["Count the registrations", "Submit the table arrangement"];
  await da.planning.saveTask(chair, "fall", null, { ...task, title: "Set up tables", steps });
  const find = async () =>
    (await da.planning.tasks(chair, "fall")).find((t) => t.title === "Set up tables")!;
  const { id } = await find();
  await da.planning.setStepDone(chair, "fall", id, { at: 1, title: steps[1]! }, true);
  await assert.rejects(
    da.planning.setStepDone(chair, "fall", id, { at: 0, title: steps[1]! }, true),
    NotFoundError,
  );
  await da.planning.saveTask(chair, "fall", id, {
    ...task,
    title: "Set up tables",
    steps: [steps[1]!, " ", steps[0]!],
  });
  assert.deepEqual((await find()).steps, [
    { title: steps[1], done: true },
    { title: steps[0], done: false },
  ]);
});

test("of two steps with the same words, each keeps its own tick", async () => {
  const steps = ["Call", "Call", "Send"];
  const input = { ...task, title: "Call twice", steps };
  await da.planning.saveTask(chair, "fall", null, input);
  const find = async () =>
    (await da.planning.tasks(chair, "fall")).find((t) => t.title === "Call twice")!;
  const { id } = await find();
  await da.planning.setStepDone(chair, "fall", id, { at: 1, title: "Call" }, true);
  await da.planning.saveTask(chair, "fall", id, { ...input, steps: [...steps, "Call"] });
  assert.deepEqual(
    (await find()).steps?.map((step) => step.done),
    [false, true, false, false],
  );
});

test("invitations are counted for a chair, and only a confirmed speaker or moderator is on the program", async () => {
  const speaker = (name: string, invitation: "invited" | "confirmed" | null) =>
    da.invitedSpeakers.create(chair, { editionId: "fall", name, invitation });
  const waiting = await speaker("Rowan Example", "invited");
  await speaker("Casey Placeholder", "confirmed");
  await speaker("Alex Sample", null);
  const session = await da.programSessions.create(chair, {
    editionId: "fall",
    title: "Opening",
    moderator: "Jordan Sample",
    moderatorInvitation: "invited",
  });
  await da.programItems.addSpeakerItem(chair, {
    sessionId: session!.id,
    speakerId: waiting!.id,
    kind: "keynote",
  });
  assert.deepEqual(await da.planning.invitations(chair, "fall"), {
    speakers: { invited: 1, confirmed: 1 },
    moderators: { invited: 1 },
  });
  assert.equal(await da.planning.invitations(officer("meetings"), "fall"), null);

  const printed = async () => {
    const { speakers, days } = await da.program.getProgramData(chair, "fall");
    const own = days[0]!.slots[0]!.items[0]!;
    return [speakers.map((s) => s.name).sort(), own.moderator, own.items[0]!.speakerName];
  };
  assert.deepEqual(await printed(), [["Alex Sample", "Casey Placeholder"], null, null]);
  const [own] = await da.programSessions.listForEdition(chair, "fall");
  assert.deepEqual(
    [own!.moderator, own!.items[0]!.speakerName],
    ["Jordan Sample", "Rowan Example"],
  );
  await da.invitedSpeakers.update(chair, waiting!.id, { invitation: "confirmed" });
  await da.programSessions.update(chair, session!.id, { moderatorInvitation: "confirmed" });
  assert.deepEqual((await printed()).slice(1), ["Jordan Sample", "Rowan Example"]);
});

test("a new name does not inherit the last person's invitation, for a speaker and a moderator alike", async () => {
  await db.prepare("UPDATE edition SET status = 'scheduled' WHERE id = 'fall'").run();
  const speaker = (await da.invitedSpeakers.create(chair, { editionId: "fall", name: "First" }))!;
  const { id } = (await da.programSessions.listForEdition(chair, "fall"))[0]!;
  const people = {
    speaker: async (name: string, invitation: Invitation | null) =>
      (await da.invitedSpeakers.update(chair, speaker.id, { name, invitation }))!.invitation,
    moderator: async (moderator: string, moderatorInvitation: Invitation | null) =>
      (await da.programSessions.update(chair, id, { moderator, moderatorInvitation }))!
        .moderatorInvitation,
  };
  const isPublic = async (name: string) => {
    const shown = JSON.stringify(await da.programSessions.getPublicProgram("fall"));
    assert.ok(!shown.includes("nvitation"), "no one's status is in the public program");
    return shown.includes(name);
  };
  for (const [who, save] of Object.entries(people)) {
    let n = 0;
    for (const status of ["invited", "confirmed", "declined"] as const) {
      const [was, next] = [`Old ${who} ${++n}`, `New ${who} ${n}`];
      await save(was, null);
      await save(was, status);
      assert.equal(await isPublic(was), status === "confirmed", `${who} ${status}`);
      assert.equal(await save(next, status), "invited", `${who} ${status}`);
      assert.equal(await isPublic(next), false, `${who} ${status}`);
    }
    // Changed in the same save, it is the new person's own; one nobody tracked stays untracked.
    assert.equal(await save(`Told ${who}`, "confirmed"), "confirmed");
    assert.equal(await isPublic(`Told ${who}`), true);
    await save(`Told ${who}`, null);
    assert.equal(await save(`Untracked ${who}`, null), null);
    assert.equal(await isPublic(`Untracked ${who}`), true);
  }
  await people.moderator("Sam Placeholder", "confirmed");
  assert.equal(await people.moderator(" ", "confirmed"), null);
});

test("a program PDF is out of date once a person on the program changes, until it is made again", async () => {
  const at = (ms: number) => new Date(Date.now() + ms).getTime();
  const { id } = await da.documents.recordGenerating(chair, {
    editionId: "fall",
    category: "program",
  });
  await da.documents.recordReady(chair, id, { r2Key: "a.pdf", fileName: "a.pdf" });
  await da.documents.publish(chair, id);
  const state = async () =>
    fileState((await da.documents.getGeneratedForEdition(chair, "fall", "program"))?.record).state;
  const madeAt = (ms: number) =>
    db.prepare("UPDATE document SET generated_at = ? WHERE id = ?").bind(at(ms), id).run();
  await madeAt(1000);
  assert.equal(await state(), "ready");
  // Made before a change to someone it could name.
  const speaker = (await da.invitedSpeakers.listForEdition(chair, "fall"))[0]!;
  const past = at(-60_000);
  await db.batch(
    ["program_session", "invited_speaker", "program_item"].map((table) =>
      db.prepare(`UPDATE ${table} SET created_at = ?, updated_at = ?`).bind(past, past),
    ),
  );
  await madeAt(-30_000);
  assert.equal(await state(), "ready");
  // Someone invited since was never on it.
  const added = await da.invitedSpeakers.create(chair, {
    editionId: "fall",
    name: "Later Example",
    invitation: "invited",
  });
  assert.equal(await state(), "ready");
  await da.invitedSpeakers.remove(chair, added!.id);
  await da.invitedSpeakers.update(chair, speaker.id, { invitation: "declined" });
  assert.equal(await state(), "stale");
  await madeAt(1000);
  assert.equal(await state(), "ready");
  await madeAt(-30_000);
  await db.prepare("UPDATE invited_speaker SET updated_at = ?").bind(past).run();
  assert.equal(await state(), "ready");
  const [session] = await da.programSessions.listForEdition(chair, "fall");
  await da.programSessions.update(chair, session!.id, { moderatorInvitation: "declined" });
  assert.equal(await state(), "stale");
});

test("registration income is the money the branch keeps: refunds owed are out, a kept fee is in", () => {
  const row = { status: "active", totalCents: 5000, paidCents: 5000, refundOwedCents: 0 };
  assert.deepEqual(
    registrationIncome([
      { ...row, balanceCents: 0 },
      { ...row, paidCents: 0, balanceCents: 5000 },
      { ...row, status: "canceled", refundOwedCents: 5000, balanceCents: 0 },
      { ...row, status: "canceled", balanceCents: 0 },
    ]),
    { received: 10_000, billed: 10_000, due: 5000 },
  );
});

test("a copied plan moves its days, starts its tasks again, and fills only empty parts", async () => {
  await da.planning.loadLines(chair, "fall");
  const { lines } = await da.planning.budget(chair, "fall");
  await da.planning.saveLine(chair, "fall", lines[0]!.id, {
    ...line,
    kind: "income",
    label: "Sponsors",
    quantity: 1,
    unitCents: 100_000,
    actualCents: 90_000,
  });
  const pricing = { people: 120, registrationCents: 7500, taxBps: 825 };
  await da.planning.savePricing(chair, "fall", pricing);
  const notes = { arrival: "Lot B", equipment: null, contract: null };
  await da.planning.saveVenueNotes(chair, "fall", notes);
  await da.planning.saveRoom(chair, "fall", null, {
    room: "Hall A",
    usedOn: "2026-10-16",
    startsAt: "15:00",
    endsAt: "20:00",
    purpose: "Registration",
    note: null,
  });
  await da.planning.saveLink(chair, "fall", null, {
    label: "Volunteer schedule",
    url: "https://example.com/volunteers",
  });
  await da.planning.saveContact(chair, "fall", null, {
    role: "Food",
    name: "Sample Caterer",
    organization: null,
    email: "U@Example.com",
    phone: "555-0100",
    note: null,
  });
  await da.planning.saveMeal(chair, "fall", null, {
    name: "Friday Lunch",
    servedOn: "2026-10-16",
    servedAt: "12:00",
    headcount: 80,
    caterer: null,
    note: null,
  });

  // A chair of one meeting is offered nothing of another, and cannot copy from or into it.
  assert.deepEqual(await da.planning.copySources(chair, "fall"), []);
  await assert.rejects(
    da.planning.copyFrom(chair, "spring", "fall", ["tasks"], false),
    ForbiddenError,
  );
  await assert.rejects(
    da.planning.copyFrom(chair, "fall", "spring", ["tasks"], false),
    ForbiddenError,
  );

  assert.deepEqual(await da.planning.emptyParts(admin, "spring"), [...PLAN_PARTS]);
  assert.deepEqual(
    (await da.planning.copySources(admin, "spring")).map((s) => s.id),
    ["fall"],
  );
  const { shift } = await da.planning.copyFrom(admin, "spring", "fall", PLAN_PARTS, false);
  assert.equal(shift, 168);
  const was = await da.planning.tasks(admin, "fall");
  const copied = await da.planning.tasks(admin, "spring");
  assert.equal(copied.length, was.length);
  const tour = copied.find((t) => t.title === "Tour the venue")!;
  assert.deepEqual([tour.dueOn, tour.doneAt, tour.owner], ["2027-03-18", null, null]);
  const budget = await da.planning.budget(admin, "spring");
  assert.deepEqual([budget.lines[0]!.unitCents, budget.lines[0]!.actualCents], [100_000, null]);
  assert.ok(budget.lines.some((own) => own.taxed));
  assert.deepEqual(budget.pricing, pricing);
  const stepsOf = (tasks: typeof was) => tasks.flatMap((t) => t.steps ?? []);
  assert.equal(stepsOf(copied).length, stepsOf(was).length);
  assert.ok(stepsOf(was).some((step) => step.done) && stepsOf(copied).every((step) => !step.done));
  // Links are to the other meeting's own documents.
  assert.deepEqual(await da.planning.links(admin, "spring"), []);
  const venue = await da.planning.venue(admin, "spring");
  assert.equal(venue.notes.arrival, "Lot B");
  assert.deepEqual([venue.rooms[0]?.room, venue.rooms[0]?.usedOn], ["Hall A", "2027-04-02"]);
  assert.equal(venue.contacts[0]?.email, "u@example.com");
  assert.deepEqual([venue.meals[0]?.servedOn, venue.meals[0]?.headcount], ["2027-04-02", null]);

  assert.deepEqual(await da.planning.emptyParts(admin, "spring"), []);
  await assert.rejects(
    da.planning.copyFrom(admin, "spring", "fall", PLAN_PARTS, false),
    /already has/,
  );
  assert.equal((await da.planning.tasks(admin, "spring")).length, was.length);

  // Only what was copied is reported: this plan has a task of its own since the page was opened.
  await da.planning.saveTask(admin, "stale", null, task);
  const partly = await da.planning.copyFrom(admin, "stale", "fall", ["tasks", "meals"], false);
  assert.deepEqual(partly.copied, ["Meals"]);

  // Without a start there is nothing to count the days from, so they are left blank.
  const blank = await da.planning.copyFrom(admin, "undated", "fall", ["tasks"], true);
  assert.equal(blank.shift, null);
  const undated = await da.planning.tasks(admin, "undated");
  assert.ok(undated.every((t) => t.dueOn === null));
  assert.equal(undated.find((t) => t.title === "Tour the venue")?.owner, "Sample Person");
});

test("deleting an account clears how to reach it from every plan, and deleting a meeting takes its plan", async () => {
  await da.account.handOverRecords("u");
  const [contact] = (await da.planning.venue(admin, "fall")).contacts;
  assert.deepEqual([contact?.name, contact?.email, contact?.phone], ["Sample Caterer", null, null]);
  await db.prepare("DELETE FROM edition WHERE id = 'fall'").run();
  for (const table of [
    "meeting_plan",
    "plan_task",
    "plan_budget_line",
    "plan_contact",
    "plan_link",
    "plan_room",
    "plan_meal",
  ]) {
    const left = await db
      .prepare(`SELECT count(*) AS n FROM ${table} WHERE edition_id = 'fall'`)
      .first<{ n: number }>();
    assert.equal(left?.n, 0, table);
  }
});
