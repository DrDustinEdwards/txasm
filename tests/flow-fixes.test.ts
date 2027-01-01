import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { generatePdf } from "../app/lib/generated-pdf.server";
import { tickOnlyAffiliation } from "../app/lib/abstract-ticks";
import { spaceSlashes, splitName } from "../app/lib/format";
import { newestMeetingFirst } from "../app/lib/vocab";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  AlreadyExistsError,
  authorMayEdit,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import {
  EDITION_STATUSES,
  EDITION_STATUS_HELP,
  EDITION_YEAR_MAX,
  EDITION_YEAR_MIN,
  meetingYear,
  newMeetingName,
  type AbstractStatus,
  type EditionStatus,
} from "../app/lib/vocab";
import { registrationWindow } from "../app/lib/data-access/registrations";
import { submissionWindow } from "../app/lib/data-access/abstract-rules";
import { lineItems } from "../app/lib/registration-lines";
import { parseFee } from "../app/lib/registration-form.server";
import {
  abstractLockedLine,
  registrationClosedLine,
  registrationDateLine,
  submissionClosedLine,
} from "../app/lib/window-notices";
import {
  editionSlugOfRegistration,
  questionsAsAccordion,
} from "../app/lib/registration-info.server";
import { openTestData } from "./d1";
import { MIGRATED_REGISTRATION_TEXT } from "./migrated-content";

// The smaller flow fixes: registration controls, the people merge, the awards and fee forms, and the sentences that
// say why a window is closed.
// A scenario: the cases run in order on one database, each starting from what the cases before it left, so run the
// file whole (a single case run alone with --test-name-pattern or .only starts from an empty meeting).
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const admin: Actor = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed" }] } as Actor;
const guest: Actor = { userId: "u-guest", grants: [] } as Actor;
const ABSTRACT_STATUSES: AbstractStatus[] = [
  "draft",
  "submitted",
  "under_review",
  "revise",
  "accepted",
  "rejected",
  "withdrawn",
];
const when = (d: Date) => d.toISOString().slice(0, 10);
let student = "";

const attendee = (email: string, extra = {}) => ({
  categoryId: student,
  firstName: "Zed",
  lastName: "Quillfeather",
  email,
  dietary: "vegan",
  emergencyContact: "Pat 555-0100",
  photoOk: false,
  ...extra,
});

before(async () => {
  ({ mf, da } = await openTestData());
  const db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO user (id, email, created_at, updated_at) VALUES ('u-admin', 'admin@example.com', 1, 1), ('u-chair', 'chair@example.com', 1, 1), ('u-guest', 'guest@example.com', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed', 'fall-2027', 'Fall meeting', 'fall', 2027, 'registration_open', 1, 1)",
    ),
  ]);
  student = (
    await da.registrationCategories.create(admin, "ed", {
      kind: "attendance",
      label: "Student",
      amountCents: 4000,
      capacity: 1,
    })
  ).id;
});

after(() => mf.dispose());

test("a registration restored over a fee's limit is refused", async () => {
  const first = await da.registrations.register(guest, "ed", attendee("one@example.com"));
  await da.registrations.setStatus(admin, first.id, "canceled");
  // The place is taken by someone else while it was canceled.
  await da.registrations.register(guest, "ed", attendee("two@example.com"));
  await assert.rejects(
    da.registrations.setStatus(admin, first.id, "active"),
    (error) => error instanceof ValidationError && /Student is full/.test(error.message),
  );
});

test("marking a payment not paid clears the method and reference", async () => {
  const row = (await da.registrations.listForEdition(admin, "ed")).find(
    (r) => r.email === "two@example.com",
  );
  assert.ok(row);
  await da.registrations.markPaid(admin, row.id, { method: "check", ref: "CHK-1001" });
  await da.registrations.setPayment(admin, row.id, "unpaid");
  const after = (await da.registrations.listForEdition(admin, "ed")).find((r) => r.id === row.id);
  assert.equal(after?.paymentStatus, "unpaid");
  assert.equal(after?.paymentMethod, null);
  assert.equal(after?.paymentRef, null);
});

test("a chair's registration list has dietary and access needs but no emergency contact; an admin's has all", async () => {
  const forChair = (await da.registrations.listForEdition(chair, "ed")).find(
    (r) => r.email === "two@example.com",
  );
  const forAdmin = (await da.registrations.listForEdition(admin, "ed")).find(
    (r) => r.email === "two@example.com",
  );
  assert.equal(forChair?.dietary, "vegan");
  assert.equal(forChair?.emergencyContact, null);
  assert.equal(forAdmin?.dietary, "vegan");
  assert.equal(forAdmin?.emergencyContact, "Pat 555-0100");
});

test("a registration's lines add up to its total", () => {
  const lines = lineItems({
    categoryLabel: "Student",
    totalCents: 10000,
    items: [{ label: "Banquet", quantity: 2, amountCents: 3000 }],
  });
  assert.deepEqual(lines, [
    { label: "Student", cents: 4000 },
    { label: "2 × Banquet", cents: 6000 },
  ]);
});

test("the early price must be lower than the regular price, and cents are not rounded", async () => {
  await assert.rejects(
    da.registrationCategories.create(admin, "ed", {
      kind: "attendance",
      label: "Odd",
      amountCents: 10000,
      earlyAmountCents: 12000,
      earlyUntil: new Date(Date.now() + 86_400_000),
    }),
    (error) => error instanceof ValidationError && /lower than the regular/.test(error.message),
  );
  const form = new FormData();
  form.set("kind", "attendance");
  form.set("label", "Odd");
  form.set("fee", "12.345");
  assert.throws(() => parseFee(form), /dollars and cents/);
  form.set("fee", "12.30");
  assert.equal(parseFee(form).amountCents, 1230);
});

test("two abstract topics that differ only by case are one topic", async () => {
  await da.abstractCategories.create(admin, {
    editionId: "ed",
    name: "Antimicrobial Microbiology",
  });
  await assert.rejects(
    da.abstractCategories.create(admin, { editionId: "ed", name: "antimicrobial microbiology" }),
    AlreadyExistsError,
  );
});

test("an award year is a year or a school year, and the same recipient is not listed twice", async () => {
  const award = await da.awards.create(admin, { name: "Sample", slug: "sample", sortOrder: 0 });
  const recipient = { awardId: award.id, personName: "Test Winner", year: "2023" };
  for (const year of ["abc", "1850", "23", "2023/24"]) {
    await assert.rejects(
      da.awardRecipients.create(admin, { ...recipient, year }),
      ValidationError,
      year,
    );
  }
  await da.awardRecipients.create(admin, { ...recipient, year: "2023-24" });
  await da.awardRecipients.create(admin, recipient);
  await assert.rejects(
    da.awardRecipients.create(admin, { ...recipient, personName: "test winner" }),
    AlreadyExistsError,
  );
  // Editing a row into a copy of another is refused too, and a row may be saved unchanged.
  const other = await da.awardRecipients.create(admin, {
    ...recipient,
    personName: "Someone Else",
  });
  await assert.rejects(
    da.awardRecipients.update(admin, other.id, { personName: "Test Winner" }),
    AlreadyExistsError,
  );
  await da.awardRecipients.update(admin, other.id, { institution: "UT" });
});

test("a meeting can be renamed, which moves its address, and not onto another meeting's season", async () => {
  await da.editions.create(admin, { name: "Spring 2028", season: "spring", year: 2028 });
  const renamed = await da.editions.rename(admin, "ed", {
    name: "Fall 2027 Meeting",
    season: "fall",
    year: 2027,
  });
  assert.equal(renamed.name, "Fall 2027 Meeting");
  await assert.rejects(
    da.editions.rename(admin, "ed", { name: "Fall 2027 Meeting", season: "spring", year: 2028 }),
    AlreadyExistsError,
  );
  await assert.rejects(
    da.editions.rename({ ...chair, grants: [{ role: "chair", editionId: "ed-other" }] }, "ed", {
      name: "x",
      season: "fall",
      year: 2027,
    }),
    ForbiddenError,
  );
});

test("a new meeting starts its Registration Information as a draft copy of the last one", async () => {
  // Spring 2028 was made in the test above; the migrations hold the kept pages and Spring 2027's.
  const db = await mf.getD1Database("DB");
  const row = await db
    .prepare("SELECT source, published_at FROM page WHERE slug = 'registration-2028-spring'")
    .first<{ source: string; published_at: number | null }>();
  assert.ok(row?.source.includes(MIGRATED_REGISTRATION_TEXT));
  assert.equal(row?.published_at, null);
  assert.equal(editionSlugOfRegistration("registration-2026-spring"), "spring-2026");
  assert.equal(editionSlugOfRegistration("registration-2026-winter"), null);
  // Each question becomes an accordion row that keeps its id; the h2 above stays a heading.
  const rows = questionsAsAccordion(
    '<h2 id="faq">FAQ</h2>\n<h3 id="q1">One?<a class="heading-anchor" href="#q1">#</a></h3>\n<p>Yes.</p>\n',
  );
  assert.match(rows, /^<h2 id="faq">FAQ<\/h2>/);
  assert.match(
    rows,
    /<details class="cap-disclosure" data-variant="card" id="q1"><summary>One\?<\/summary><div class="cap-disclosure-body"><p>Yes\.<\/p><\/div><\/details>/,
  );
});

test("the payment instructions are saved with the meeting and cleared when emptied", async () => {
  const saved = await da.editions.update(admin, "ed", {
    paymentInstructions: "  Make checks out to TB-ASM.  ",
  });
  assert.equal(saved.paymentInstructions, "Make checks out to TB-ASM.");
  const cleared = await da.editions.update(admin, "ed", { paymentInstructions: "   " });
  assert.equal(cleared.paymentInstructions, null);
});

test("a membership's end follows its meeting's end date when that date changes", async () => {
  const db = await mf.getD1Database("DB");
  const starts = Date.UTC(2026, 9, 1, 12, 0, 0, 250);
  await db.batch([
    db.prepare(
      "INSERT INTO person (id, display_name, given_name, family_name, created_at, updated_at) VALUES ('p-ends', 'End Date', 'End', 'Date', 1, 1)",
    ),
    db
      .prepare(
        "INSERT INTO membership (id, person_id, kind, edition_id, starts_at, ends_at, created_at) VALUES ('m-ends', 'p-ends', 'registration', 'ed', ?, 1, 1)",
      )
      .bind(starts),
  ]);
  const endsAt = async () =>
    (
      await db
        .prepare("SELECT ends_at FROM membership WHERE id = 'm-ends'")
        .first<{ ends_at: number }>()
    )?.ends_at;
  const before = (await da.editions.getById(admin, "ed")).meetingEndsAt;
  await da.editions.update(admin, "ed", { meetingEndsAt: new Date(Date.UTC(2027, 3, 10)) });
  assert.equal(await endsAt(), Date.UTC(2028, 3, 10));
  await da.editions.update(admin, "ed", { meetingEndsAt: null });
  assert.equal(await endsAt(), Date.UTC(2027, 9, 1, 12, 0, 0, 250));
  await da.editions.update(admin, "ed", { meetingEndsAt: before });
});

test("merging two people can be undone, shows the merged spellings, and the review list changes nothing", async () => {
  const db = await mf.getD1Database("DB");
  const make = async (id: string, name: string, institution: string) => {
    await db
      .prepare(
        "INSERT INTO person (id, display_name, given_name, family_name, institution, created_at, updated_at) VALUES (?, ?, 'X', 'Y', ?, 1, 1)",
      )
      .bind(id, name, institution)
      .run();
    await da.people.addName(admin, id, name);
  };
  await make("p-win", "Ali Azghani", "UT Dallas");
  await make("p-lose", "Ali O Azghani", "UT Dallas");
  const total = await da.people.count(admin);
  assert.ok(total >= 2);
  assert.equal((await da.people.list(admin, "", 1, 1)).length, 1);

  await da.people.merge(admin, "p-win", "p-lose");
  assert.equal(await da.people.count(admin), total - 1);
  const winner = await da.people.get(admin, "p-win");
  assert.deepEqual(
    winner.mergedFrom.map((m) => m.displayName),
    ["Ali O Azghani"],
  );
  assert.equal(winner.mergedFrom[0]?.names[0]?.name, "Ali O Azghani");
  const loser = await da.people.get(admin, "p-lose");
  assert.equal(loser.mergedInto?.displayName, "Ali Azghani");
  await assert.rejects(
    da.people.update(admin, "p-lose", { displayName: "Changed" }),
    /merged into another person/,
  );

  const before = await da.people.count(admin);
  const review = await da.people.listToReview(admin);
  assert.ok(review.officers.suggestions);
  assert.equal(await da.people.count(admin), before);

  await da.people.split(admin, "p-lose");
  assert.equal(await da.people.count(admin), total);
  assert.equal((await da.people.get(admin, "p-lose")).mergedInto, null);
  assert.equal((await da.people.get(admin, "p-win")).mergedFrom.length, 0);
});

test("the sentences say why a window is closed, from the stage and the dates together", () => {
  const dates = {
    submissionOpensAt: new Date("2026-12-01"),
    submissionDeadline: new Date("2027-06-01"),
  };
  const now = new Date("2026-12-08").getTime();
  // Registration is the stage, submission opened on paper already: do not promise a date that has passed.
  assert.equal(
    submissionClosedLine({ ...dates, status: "registration_open" }, "notYet", when, now),
    "Submission is not open yet.",
  );
  assert.match(
    submissionClosedLine(
      { ...dates, submissionOpensAt: new Date("2027-01-01"), status: "registration_open" },
      "notYet",
      when,
      now,
    ),
    /planned to open 2027-01-01/,
  );
  assert.match(
    submissionClosedLine({ ...dates, status: "review" }, "closed", when, now),
    /closed for this meeting/,
  );
  assert.match(
    submissionClosedLine({ ...dates, status: "submission_open" }, "closed", when, now),
    /deadline was 2027-06-01/,
  );

  const locked = (
    abstractStatus: Parameters<typeof abstractLockedLine>[0]["abstractStatus"],
    status: EditionStatus,
    at = now,
  ) => abstractLockedLine({ abstractStatus, edition: { ...dates, status }, when, now: at });
  // Deadline in the future, stage moved on: the text must not say the deadline passed.
  assert.doesNotMatch(locked("under_review", "review"), /deadline/);
  assert.match(locked("submitted", "review"), /closed for this meeting/);
  assert.match(locked("withdrawn", "submission_open"), /withdrawn/);
  assert.match(locked("accepted", "review"), /is decided/);
  assert.match(locked("revise", "scheduled"), /revisions are closed/);
  assert.match(
    locked("submitted", "submission_open", new Date("2027-07-01").getTime()),
    /deadline was 2027-06-01/,
  );

  // The sentence agrees with authorMayEdit for every status in every window: whenever the author may not edit, the line
  // names the true reason, and it never calls revisions closed for an abstract that is not in revision.
  const windows: Array<[EditionStatus, number]> = [
    ["submission_open", now],
    ["submission_open", new Date("2027-07-01").getTime()],
    ["review", now],
    ["scheduled", now],
  ];
  for (const abstractStatus of ABSTRACT_STATUSES) {
    for (const [status, at] of windows) {
      const edition = { ...dates, status };
      const line = abstractLockedLine({ abstractStatus, edition, when, now: at });
      const label = `${abstractStatus} in ${status} at ${at}`;
      if (!authorMayEdit(edition, abstractStatus, at)) {
        assert.match(line, /can no longer be edited|cannot be edited/, label);
      }
      assert.equal(/revisions are closed/.test(line), abstractStatus === "revise", label);
      assert.equal(/withdrawn/.test(line), abstractStatus === "withdrawn", label);
    }
  }
  // Open submission lets a draft, a submitted abstract, one under review and one in revision be edited; the rest stay
  // read-only.
  const openEd = { ...dates, status: "submission_open" as const };
  for (const abstractStatus of ABSTRACT_STATUSES) {
    assert.equal(
      authorMayEdit(openEd, abstractStatus, now),
      ["draft", "submitted", "under_review", "revise"].includes(abstractStatus),
      abstractStatus,
    );
  }

  const reg = {
    status: "registration_open" as const,
    registrationOpensAt: null,
    registrationClosesAt: new Date("2026-10-01"),
  };
  assert.equal(registrationDateLine(reg, when, now), "Registration closed 2026-10-01");
  assert.equal(
    registrationDateLine({ ...reg, registrationClosesAt: new Date("2027-01-01") }, when, now),
    "Registration closes 2027-01-01",
  );
  assert.equal(registrationClosedLine(reg, "closed", when, now), "Registration closed 2026-10-01.");
});

test("renaming a meeting moves its generated documents and Registration Information page with it", async () => {
  const db = await mf.getD1Database("DB");
  const made = await da.editions.create(admin, { name: "Fall 2031", season: "fall", year: 2031 });
  const doc = await da.documents.recordGenerating(admin, {
    editionId: made.id,
    category: "abstract_book",
  });
  assert.equal(
    (
      await db
        .prepare("SELECT slug FROM document WHERE id = ?")
        .bind(doc.id)
        .first<{ slug: string }>()
    )?.slug,
    "fall-2031-abstract-book",
  );
  await da.editions.rename(admin, made.id, { name: "Spring 2032", season: "spring", year: 2032 });
  const moved = await db
    .prepare("SELECT slug, title, year, season FROM document WHERE id = ?")
    .bind(doc.id)
    .first<{ slug: string; title: string; year: number; season: string }>();
  assert.deepEqual(moved, {
    slug: "spring-2032-abstract-book",
    title: "Spring 2032 Abstract Book",
    year: 2032,
    season: "spring",
  });
  const pages = await db
    .prepare(
      "SELECT slug FROM page WHERE slug IN ('registration-2031-fall', 'registration-2032-spring')",
    )
    .all<{ slug: string }>();
  assert.deepEqual(
    pages.results.map((p: { slug: string }) => p.slug),
    ["registration-2032-spring"],
  );
});

test("a year outside the meetings' range is refused when a meeting is made", async () => {
  for (const year of [1800, 2500, 2027.5]) {
    await assert.rejects(
      da.editions.create(admin, { name: "Odd", season: "spring", year }),
      ValidationError,
    );
  }
});

test("of the upcoming meetings, a dated one comes before one with no date", async () => {
  const dated = await da.editions.create(admin, { name: "Dated", season: "spring", year: 2040 });
  const undated = await da.editions.create(admin, { name: "Undated", season: "fall", year: 2040 });
  for (const id of [undated.id, dated.id]) {
    await da.editions.update(admin, id, { status: "registration_open" });
  }
  await da.editions.update(admin, dated.id, { meetingStartsAt: new Date(Date.UTC(2040, 3, 1)) });
  const names = (await da.editions.listUpcoming()).map((e) => e.name);
  assert.ok(names.indexOf("Dated") < names.indexOf("Undated"));
});

test("two chairs who start a document together: one gets it", async () => {
  const made = await da.editions.create(admin, { name: "Fall 2041", season: "fall", year: 2041 });
  const input = { editionId: made.id, category: "program" as const };
  const first = await da.documents.recordGenerating(admin, input);
  await da.documents.recordFailed(admin, first.id);
  const results = await Promise.allSettled([
    da.documents.recordGenerating(admin, input),
    da.documents.recordGenerating(admin, input),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
});

test("a published PDF whose last run failed can still be renamed, and one with no file is not published", async () => {
  const made = await da.editions.create(admin, { name: "Fall 2047", season: "fall", year: 2047 });
  const input = { editionId: made.id, category: "program" as const };
  const { id } = await da.documents.recordGenerating(admin, input);
  await da.documents.recordFailed(admin, id);
  await assert.rejects(da.documents.publish(admin, id), /Generate the document/);
  await da.documents.recordReady(admin, id, { r2Key: "p.pdf", fileName: "p.pdf" });
  // A meeting's page publishes its own document only: another meeting's id posted to it is not found.
  await assert.rejects(da.documents.publish(admin, id, "another-meeting"), NotFoundError);
  await da.documents.publish(admin, id, made.id);
  await da.documents.recordFailed(admin, id);
  assert.equal((await da.documents.update(admin, id, { title: "Program" }))?.title, "Program");

  // A run that outlived its claim and was started again does not write over the newer run.
  const stale = await da.documents.recordGenerating(admin, input);
  await new Promise((resolve) => setTimeout(resolve, 5));
  await da.documents.recordReady(admin, id, { r2Key: "newer.pdf", fileName: "p.pdf" });
  const late = { r2Key: "stale.pdf", fileName: "p.pdf" };
  await assert.rejects(da.documents.recordReady(admin, id, late, stale.claimedAt), /newer run/);
  await da.documents.recordFailed(admin, id, stale.claimedAt);
  const row = await da.documents.update(admin, id, { title: "Program" });
  assert.deepEqual([row?.genStatus, row?.r2Key], ["ready", "newer.pdf"]);
});

test("a meeting's word limit has the same ceiling as the site's", async () => {
  const made = await da.editions.create(admin, { name: "Fall 2048", season: "fall", year: 2048 });
  await da.editions.update(admin, made.id, { abstractWordLimit: 5000 });
  const over = da.editions.update(admin, made.id, { abstractWordLimit: 5001 });
  await assert.rejects(over, /from 1 to 5000/);
});

test("a generated PDF whose row cannot be saved leaves no file behind", async () => {
  const made = await da.editions.create(admin, {
    name: "Spring 2046",
    season: "spring",
    year: 2046,
  });
  const files = new Set<string>();
  const env = {
    BOOKS: {
      put: async (key: string) => void files.add(key),
      delete: async (key: string) => void files.delete(key),
    },
  } as unknown as Env;
  let stored = 0;
  const failing = {
    ...da,
    documents: {
      ...da.documents,
      recordReady: async () => {
        stored = files.size;
        throw new Error("no database");
      },
    },
  } as typeof da;
  const result = await generatePdf(env, failing, admin, {
    editionId: made.id,
    category: "abstract_book",
    stem: "book",
    html: "",
    origin: "https://txasm.org",
    what: "the book",
    fileName: () => "book.pdf",
    render: async () => new Uint8Array([1]),
  });
  assert.equal(result, "failed");
  assert.equal(stored, 1);
  assert.equal(files.size, 0);
});

test("a file kept from an earlier run keeps the time it was generated", async () => {
  const made = await da.editions.create(admin, { name: "Fall 2042", season: "fall", year: 2042 });
  const doc = await da.documents.recordGenerating(admin, {
    editionId: made.id,
    category: "program",
  });
  await da.documents.recordReady(admin, doc.id, { r2Key: "k/old.pdf", fileName: "old.pdf" });
  const db = await mf.getD1Database("DB");
  await db.prepare("UPDATE document SET generated_at = 1000 WHERE id = ?").bind(doc.id).run();
  // A failed run reports the old file again: the same key, so the time stays.
  await da.documents.recordReady(admin, doc.id, { r2Key: "k/old.pdf", fileName: "old.pdf" });
  const row = await db
    .prepare("SELECT generated_at FROM document WHERE id = ?")
    .bind(doc.id)
    .first<{ generated_at: number }>();
  assert.equal(row?.generated_at, 1000);
  await da.documents.recordReady(admin, doc.id, { r2Key: "k/new.pdf", fileName: "new.pdf" });
  const next = await db
    .prepare("SELECT generated_at FROM document WHERE id = ?")
    .bind(doc.id)
    .first<{ generated_at: number }>();
  assert.ok((next?.generated_at ?? 0) > 1000);
});

test("a new meeting left unnamed is named year first, and the year stays in the one range", () => {
  assert.equal(newMeetingName("", "spring", 2027), "2027 Spring Meeting");
  assert.equal(newMeetingName("  ", "fall", 2028), "2028 Fall Meeting");
  assert.equal(newMeetingName("Joint Meeting", "fall", 2028), "Joint Meeting");
  assert.equal(meetingYear("2027"), 2027);
  assert.equal(meetingYear(String(EDITION_YEAR_MIN)), EDITION_YEAR_MIN);
  assert.equal(meetingYear(String(EDITION_YEAR_MAX + 1)), null);
  assert.equal(meetingYear("27.5"), null);
  assert.equal(meetingYear(""), null);
});

test("the line under the Stage select says what registration and abstracts do at that stage", () => {
  const open = { registrationOpensAt: null, registrationClosesAt: null };
  const subs = { submissionOpensAt: null, submissionDeadline: null };
  const held: EditionStatus[] = ["scheduled", "complete", "archived"];
  for (const status of EDITION_STATUSES) {
    const help = EDITION_STATUS_HELP[status];
    const reg = registrationWindow({ ...open, status });
    assert.equal(
      /Registration (is|stays) open|Registration and/.test(help),
      reg === "open",
      status,
    );
    assert.equal(/Registration is closed/.test(help), reg === "closed", status);
    assert.equal(
      /abstract submission are open/.test(help),
      submissionWindow({ ...subs, status }) === "open",
      status,
    );
    assert.equal(/abstracts are public/i.test(help), held.includes(status), status);
  }
});

test("with one affiliation every author with none is ticked for it; with two nothing is chosen for them", () => {
  const author = { firstName: "Mia", affiliationOrdinals: [] as number[] };
  assert.deepEqual(
    tickOnlyAffiliation([author, author], 1).map((a) => a.affiliationOrdinals),
    [[1], [1]],
  );
  assert.deepEqual(tickOnlyAffiliation([author], 2)[0]?.affiliationOrdinals, []);
  assert.deepEqual(tickOnlyAffiliation([author], 0)[0]?.affiliationOrdinals, []);
});

test("a signed-in name splits the same way on every form: the last word is the last name", () => {
  assert.deepEqual(splitName("Mary Ann  Smith "), { firstName: "Mary Ann", lastName: "Smith" });
  assert.deepEqual(splitName("Cher"), { firstName: "Cher", lastName: "" });
  assert.deepEqual(splitName(null), { firstName: "", lastName: "" });
});

test("meetings list newest first by year and season, with or without a start date", async () => {
  const rows = [
    { year: 1967, season: "fall" },
    { year: 2027, season: "spring" },
    { year: 1984, season: "fall" },
    { year: 2027, season: "fall" },
  ] as const;
  assert.deepEqual(
    [...rows].sort(newestMeetingFirst).map((r) => `${r.year} ${r.season}`),
    ["2027 fall", "2027 spring", "1984 fall", "1967 fall"],
  );
  // The admin's meeting list comes from the data layer in the same order, though none of these has a start date.
  const db = await mf.getD1Database("DB");
  await db.batch(
    [
      ["ord-a", "fall-1967", "fall", 1967],
      ["ord-b", "spring-1984", "spring", 1984],
      ["ord-c", "fall-1984", "fall", 1984],
    ].map(([id, slug, season, year]) =>
      db
        .prepare(
          "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'archived', 1, 1)",
        )
        .bind(id, slug, slug, season, year),
    ),
  );
  const listed = (await da.editions.list(admin)).filter((e) => e.id.startsWith("ord-"));
  assert.deepEqual(
    listed.map((e) => e.id),
    ["ord-c", "ord-b", "ord-a"],
  );
  const all = await da.editions.list(admin);
  assert.deepEqual(all, [...all].sort(newestMeetingFirst));
});

test("names and schools printed with a slash read with a space on each side, numbers left alone", () => {
  assert.equal(spaceSlashes("Ana Ruiz/Ben Ode"), "Ana Ruiz / Ben Ode");
  assert.equal(spaceSlashes("Ana Ruiz /Ben Ode"), "Ana Ruiz / Ben Ode");
  assert.equal(spaceSlashes("Ruiz Jr./Ode"), "Ruiz Jr. / Ode");
  assert.equal(
    spaceSlashes("Gulf Coast College/Hill Country University"),
    "Gulf Coast College / Hill Country University",
  );
  assert.equal(spaceSlashes("1/2 day"), "1/2 day");
  assert.equal(spaceSlashes("w/o"), "w/o");
  assert.equal(spaceSlashes("Ana and/or Ben"), "Ana and/or Ben");
  assert.equal(spaceSlashes("Ana/Ben/Cy"), "Ana / Ben / Cy");
  assert.equal(spaceSlashes(null), null);
});

test("an award recipient's school and mentor are saved with the slash spaced", async () => {
  const award = await da.awards.create(admin, {
    name: "Slash Sample",
    slug: "slash-sample",
    sortOrder: 0,
  });
  const saved = await da.awardRecipients.create(admin, {
    awardId: award.id,
    personName: "Test Winner",
    year: "2024",
    institution: "Gulf Coast College/Hill Country University",
    mentor: "Ana Ruiz/Ben Ode",
  });
  assert.equal(saved.institution, "Gulf Coast College / Hill Country University");
  assert.equal(saved.mentor, "Ana Ruiz / Ben Ode");
});
