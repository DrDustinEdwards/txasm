import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import {
  type Actor,
  AlreadyExistsError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../app/lib/data-access";
import { refundsEndAt } from "../app/lib/data-access/registrations";
import { publicEditionSummary } from "../app/lib/data-access/public-abstracts";
import { renderCertificates } from "../app/lib/certificate-html";
import { printBaseStyles } from "../app/lib/cover";
import { printPage } from "../app/lib/print-page";
import { footerColumns } from "../app/lib/footer-links";
import { yearRange, formatYears } from "../app/lib/year-range";
import { openTestData } from "./d1";

// The 2026-12-09 audit's flow fixes: a judging result recorded as an award (FLO-6), copied certificate wording and the
// certificate of attendance (FLO-7), what a reviewer sees and the meeting that hides authors (FLO-12), the registration
// agreements as settings (FLO-21, COD-81), the abstracts list note (COD-60), the national meetings (COD-74), US Letter
// (COD-83), the footer (PUB-15), year ranges (PUB-21) and an author deleting their own draft.
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
let db: Awaited<ReturnType<Miniflare["getD1Database"]>>;
const admin = { userId: "u-admin", grants: [{ role: "admin", editionId: null }] } as Actor;
const chair = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-a" }] } as Actor;
const chairB = { userId: "u-chairb", grants: [{ role: "chair", editionId: "ed-b" }] } as Actor;
const chairBoth = {
  userId: "u-both",
  grants: [
    { role: "chair", editionId: "ed-a" },
    { role: "chair", editionId: "ed-b" },
  ],
} as Actor;
const reviewer = { userId: "u-rev", grants: [{ role: "reviewer", editionId: "ed-a" }] } as Actor;
const author = { userId: "u-author", grants: [] } as Actor;
const stranger = { userId: "u-stranger", grants: [] } as Actor;

/** A judge's scored sheet for a poster, in a meeting whose judging is closed: what a recorded award needs. */
const judged = (editionId: string, abstractId: string) =>
  db.batch(
    [
      `INSERT INTO judging_item (id, edition_id, rubric, section, label, created_at) VALUES ('ji-${editionId}', '${editionId}', 'poster', 'content', 'Clarity', 1)`,
      `INSERT INTO judge_assignment (id, edition_id, abstract_id, judge_id, submitted_at, created_at, updated_at) VALUES ('ja-${abstractId}', '${editionId}', '${abstractId}', 'u-rev', 1, 1, 1)`,
      `INSERT INTO judging_score (assignment_id, item_id, score) VALUES ('ja-${abstractId}', 'ji-${editionId}', 3)`,
      `INSERT INTO judging_round (edition_id, closed_at, updated_at) VALUES ('${editionId}', 1, 1)`,
    ].map((sql) => db.prepare(sql)),
  );

before(async () => {
  ({ mf, da } = await openTestData());
  db = await mf.getD1Database("DB");
  const user = (id: string) =>
    db
      .prepare("INSERT INTO user (id, email, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
      .bind(id, `${id}@example.com`, id);
  await db.batch([
    ...["u-admin", "u-chair", "u-chairb", "u-both", "u-rev", "u-author", "u-stranger"].map(user),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-a', 'spring-2027', 'Sample meeting', 'spring', 2027, 'complete', 1, 1), ('ed-b', 'fall-2026', 'Earlier meeting', 'fall', 2026, 'complete', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO abstract_category (id, edition_id, name, created_at) VALUES ('cat-a', 'ed-a', 'Sample topic', 1)",
    ),
    db.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, category_id, title, status, level, format, presentation_preference, in_competition, mentor_name, created_at, updated_at) VALUES ('a-win', 'ed-a', 'u-author', 'cat-a', 'Winning work', 'accepted', 'undergraduate', 'poster', 'poster', 1, 'Pat Mentor', 1, 1), ('a-plain', 'ed-a', 'u-author', 'cat-a', 'Not entered', 'accepted', 'faculty', 'oral', 'oral', 0, NULL, 1, 1), ('a-draft', 'ed-a', 'u-author', NULL, 'A draft', 'draft', NULL, NULL, 'either', 0, NULL, 1, 1), ('a-sent', 'ed-a', 'u-author', NULL, 'Sent', 'submitted', NULL, NULL, 'either', 0, NULL, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, is_presenting, created_at) VALUES ('au-1', 'a-win', 'Quinn', 'Student', 'quinn@example.com', 1, 1, 1), ('au-2', 'a-win', 'Pat', 'Mentor', 'pat@example.com', 2, 0, 1), ('au-3', 'a-draft', 'Quinn', 'Student', 'quinn@example.com', 1, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('af-1', 'a-win', 1, 'Sample University')",
    ),
    db.prepare(
      "INSERT INTO award (id, slug, name, created_at, updated_at) VALUES ('aw-1', 'best-poster', 'Best Poster', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO review_assignment (id, edition_id, abstract_id, reviewer_id, assigned_at, created_at) VALUES ('ra-1', 'ed-a', 'a-win', 'u-rev', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO registration_category (id, edition_id, label, amount_cents, created_at) VALUES ('fee-a', 'ed-a', 'Member', 5000, 1)",
    ),
    db.prepare(
      "INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, total_cents, checked_in_at, created_at, updated_at) VALUES ('reg-in', 'ed-a', 'u-author', 'fee-a', 'Member', 'Quinn', 'Student', 'quinn@example.com', 5000, 5, 1, 1), ('reg-away', 'ed-a', 'u-stranger', 'fee-a', 'Member', 'Sam', 'Absent', 'sam@example.com', 5000, NULL, 1, 1)",
    ),
  ]);
});

after(async () => {
  await mf.dispose();
});

test("a judging result is recorded as an award from the abstract, once, by the meeting's chair only", async () => {
  const input = { editionId: "ed-a", abstractId: "a-win", awardId: "aw-1", placement: "1st" };
  // Not while judging is open, and not for an entry no judge scored.
  await assert.rejects(da.awardRecords.recordFromJudging(chair, input), /Close judging/);
  await db
    .prepare("INSERT INTO judging_round (edition_id, closed_at, updated_at) VALUES ('ed-a', 1, 1)")
    .run();
  await assert.rejects(da.awardRecords.recordFromJudging(chair, input), /No judge scored/);
  await db.prepare("DELETE FROM judging_round").run();
  await judged("ed-a", "a-win");
  await assert.rejects(da.awardRecords.recordFromJudging(chairB, input), ForbiddenError);
  await assert.rejects(da.awardRecords.recordFromJudging(stranger, input), ForbiddenError);
  await assert.rejects(da.awardRecords.forResults(chairB, "ed-a", ["a-win"]), ForbiddenError);
  // Only an entry in the meeting's competition can be recorded from the results.
  await assert.rejects(
    da.awardRecords.recordFromJudging(chair, { ...input, abstractId: "a-plain" }),
    NotFoundError,
  );
  await assert.rejects(
    da.awardRecords.recordFromJudging(chair, { ...input, awardId: "no-such" }),
    ValidationError,
  );

  // With no author marked as presenting, the first author is not taken for the winner.
  await db.prepare("UPDATE author SET is_presenting = 0 WHERE id = 'au-1'").run();
  await assert.rejects(da.awardRecords.recordFromJudging(chair, input), /no presenting author/);
  await db.prepare("UPDATE author SET is_presenting = 1 WHERE id = 'au-1'").run();

  const made = await da.awardRecords.recordFromJudging(chair, input);
  assert.equal(made.awardSlug, "best-poster");
  const row = await db
    .prepare("SELECT * FROM award_recipient WHERE abstract_id = 'a-win'")
    .first<Record<string, unknown>>();
  assert.equal(row?.person_name, "Quinn Student");
  assert.equal(row?.institution, "Sample University");
  assert.equal(row?.mentor, "Pat Mentor");
  assert.equal(row?.edition_id, "ed-a");
  assert.equal(row?.year, "2027");
  assert.equal(row?.placement, "1st");
  assert.equal(row?.category, "Sample topic");

  await assert.rejects(
    da.awardRecords.recordFromJudging(chair, { ...input, placement: "2nd" }),
    AlreadyExistsError,
  );
  const { awards, recorded } = await da.awardRecords.forResults(chair, "ed-a", ["a-win"]);
  assert.deepEqual(
    awards.map((a) => a.name),
    ["Best Poster"],
  );
  assert.deepEqual(recorded["a-win"], [
    { awardName: "Best Poster", awardSlug: "best-poster", placement: "1st" },
  ]);
  // The winner's award certificate finds the recorded row.
  const certs = await da.certificates.list(chair, "ed-a");
  assert.deepEqual(
    certs.awards.map((r) => r.name),
    ["Quinn Student"],
  );
});

test("each presenting author is recorded and linked, and the same person can win at both meetings of a year", async () => {
  await db.batch([
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-f', 'fall-2027', 'Fall meeting', 'fall', 2027, 'complete', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, level, format, in_competition, created_at, updated_at) VALUES ('a-two', 'ed-f', 'u-author', 'Shared work', 'accepted', 'undergraduate', 'poster', 1, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, is_presenting, created_at) VALUES ('au-4', 'a-two', 'Quinn', 'Student', 'quinn@example.com', 1, 1, 1), ('au-5', 'a-two', 'Rae', 'Second', 'u-stranger@example.com', 2, 1, 1), ('au-6', 'a-two', 'Pat', 'Mentor', NULL, 3, 0, 1)",
    ),
    db.prepare(
      "INSERT INTO affiliation (id, abstract_id, ordinal, institution) VALUES ('af-2', 'a-two', 1, 'Sample University'), ('af-3', 'a-two', 2, 'Other College')",
    ),
    db.prepare(
      "INSERT INTO author_affiliation (author_id, affiliation_id) VALUES ('au-4', 'af-2'), ('au-5', 'af-3')",
    ),
  ]);
  // Quinn already holds this award from the spring meeting of the same year (the test before this one).
  const input = { editionId: "ed-f", abstractId: "a-two", awardId: "aw-1", placement: "1st" };
  await judged("ed-f", "a-two");
  await da.awardRecords.recordFromJudging(admin, input);
  const recorded = async () =>
    (
      await db
        .prepare(
          "SELECT person_name, institution, edition_id FROM award_recipient WHERE abstract_id = 'a-two' ORDER BY person_name",
        )
        .all()
    ).results;
  const both = [
    { person_name: "Quinn Student", institution: "Sample University", edition_id: "ed-f" },
    { person_name: "Rae Second", institution: "Other College", edition_id: "ed-f" },
  ];
  assert.deepEqual(await recorded(), both);
  await assert.rejects(da.awardRecords.recordFromJudging(admin, input), AlreadyExistsError);
  // The results page lists the award once, however many presenters share it.
  const results = await da.awardRecords.forResults(admin, "ed-f", ["a-two"]);
  assert.equal(results.recorded["a-two"].length, 1);
  const { groups } = await da.judgeScores.results(admin, "ed-f");
  assert.deepEqual(
    groups.flatMap((g) => g.entries.map((e) => e.presenter)),
    ["Quinn Student, Rae Second"],
  );
  // One recorded before the other was marked as presenting: only the missing one is added.
  await db.prepare("DELETE FROM award_recipient WHERE person_name = 'Rae Second'").run();
  await da.awardRecords.recordFromJudging(admin, input);
  assert.deepEqual(await recorded(), both);

  // The second presenter downloads their own once released.
  const settings = await da.certificates.settings(admin, "ed-f");
  await da.certificates.save(admin, "ed-f", { ...settings, released: true });
  const mine = (await da.certificates.mine(stranger)).filter((c) => c.kind === "award");
  assert.equal(mine.length, 1);
  const print = await da.certificates.forPrint(stranger, "ed-f", "award", mine[0].key);
  assert.deepEqual(
    print.recipients.map((r) => r.name),
    ["Rae Second"],
  );
});

test("a recipient typed in by hand is a repeat at one meeting, or where a meeting is not named", async () => {
  const typed = { awardId: "aw-1", year: "2027", personName: "Kit Typed", placement: "1st" };
  await da.awardRecipients.create(admin, { ...typed, editionId: "ed-a" });
  const fall = await da.awardRecipients.create(admin, { ...typed, editionId: "ed-f" });
  for (const editionId of ["ed-a", null]) {
    await assert.rejects(
      da.awardRecipients.create(admin, { ...typed, editionId }),
      AlreadyExistsError,
    );
  }
  await assert.rejects(
    da.awardRecipients.update(admin, fall.id, { editionId: "ed-a" }),
    AlreadyExistsError,
  );
  // A record moved to another meeting no longer points at the first meeting's abstract.
  const moved = await da.awardRecipients.create(admin, {
    ...typed,
    personName: "Mo Moved",
    editionId: "ed-a",
  });
  await db
    .prepare("UPDATE award_recipient SET abstract_id = 'a-win' WHERE id = ?")
    .bind(moved.id)
    .run();
  await da.awardRecipients.update(admin, moved.id, { institution: "UT" });
  const at = () =>
    db
      .prepare("SELECT abstract_id FROM award_recipient WHERE id = ?")
      .bind(moved.id)
      .first<{ abstract_id: string | null }>();
  assert.equal((await at())?.abstract_id, "a-win");
  await da.awardRecipients.update(admin, moved.id, { editionId: "ed-f" });
  assert.equal((await at())?.abstract_id, null);
});

test("certificate wording is copied from another meeting the chair also chairs, only into one with none", async () => {
  const wording = {
    presentationHeading: "Certificate of Presentation",
    presentationText: "{name} presented {title}.",
    awardHeading: "Award",
    awardText: "{name} won {award}.",
    attendanceHeading: "Certificate of Attendance",
    attendanceText: "{name} attended {meeting}.",
    signer1Name: "Pat President",
    signer1Title: "President",
    signer2Name: "",
    signer2Title: "",
    released: true,
  };
  await da.certificates.save(chairB, "ed-b", wording);
  assert.deepEqual(await da.certificates.copySources(chair, "ed-a"), []);
  assert.deepEqual(
    (await da.certificates.copySources(chairBoth, "ed-a")).map((e) => e.id),
    ["ed-b"],
  );
  await assert.rejects(da.certificates.copyFrom(chair, "ed-a", "ed-b"), ForbiddenError);
  await assert.rejects(da.certificates.copyFrom(stranger, "ed-a", "ed-b"), ForbiddenError);
  await assert.rejects(da.certificates.copyFrom(chairBoth, "ed-a", "ed-a"), ValidationError);
  // Wording another chair typed between the copy's check and its write stays (a trigger stands in for that chair).
  await db.batch([
    db.prepare(
      "INSERT OR IGNORE INTO edition_certificate (edition_id, created_at, updated_at) VALUES ('ed-a', 1, 1)",
    ),
    db.prepare(
      "CREATE TRIGGER typed_meanwhile BEFORE INSERT ON edition_certificate BEGIN UPDATE edition_certificate SET award_text = 'Typed meanwhile' WHERE edition_id = NEW.edition_id; END",
    ),
  ]);
  await da.certificates.copyFrom(chairBoth, "ed-a", "ed-b");
  const raced = await da.certificates.settings(chair, "ed-a");
  assert.deepEqual([raced.awardText, raced.signer1Name], ["Typed meanwhile", ""]);
  await db.batch([
    db.prepare("DROP TRIGGER typed_meanwhile"),
    db.prepare("UPDATE edition_certificate SET award_text = NULL WHERE edition_id = 'ed-a'"),
  ]);
  await da.certificates.copyFrom(chairBoth, "ed-a", "ed-b");
  const copied = await da.certificates.settings(chair, "ed-a");
  assert.equal(copied.attendanceText, "{name} attended {meeting}.");
  assert.equal(copied.signer1Name, "Pat President");
  // The release is each meeting's own.
  assert.equal(copied.releasedAt, null);
  await assert.rejects(da.certificates.copyFrom(chairBoth, "ed-a", "ed-b"), ValidationError);
  assert.deepEqual(await da.certificates.copySources(chairBoth, "ed-a"), []);
});

test("a checked-in registrant gets a certificate of attendance; no one else gets theirs", async () => {
  // Not before the meeting has started, and not while the registration is unpaid.
  const offered = async () =>
    (await da.certificates.list(chair, "ed-a")).attendance.map((r) => r.key);
  const run = (sql: string, ...values: unknown[]) =>
    db
      .prepare(sql)
      .bind(...values)
      .run();
  await run("UPDATE registration SET payment_status = 'paid' WHERE id = 'reg-in'");
  assert.deepEqual(await offered(), []);
  await run("UPDATE edition SET meeting_starts_at = ? WHERE id = 'ed-a'", Date.now() + 86_400_000);
  assert.deepEqual(await offered(), []);
  await run("UPDATE edition SET meeting_starts_at = ? WHERE id = 'ed-a'", Date.now() - 1000);
  await run("UPDATE registration SET payment_status = 'unpaid' WHERE id = 'reg-in'");
  assert.deepEqual(await offered(), []);
  await run("UPDATE registration SET payment_status = 'waived' WHERE id = 'reg-in'");
  const { attendance } = await da.certificates.list(chair, "ed-a");
  assert.deepEqual(
    attendance.map((r) => r.key),
    ["reg-in"],
  );
  const settings = await da.certificates.settings(chair, "ed-a");
  await da.certificates.save(chair, "ed-a", { ...settings, released: false });
  await assert.rejects(
    da.certificates.forPrint(author, "ed-a", "attendance", "reg-in"),
    ForbiddenError,
  );
  await da.certificates.save(chair, "ed-a", { ...settings, released: true });
  const printed = await da.certificates.forPrint(author, "ed-a", "attendance", "reg-in");
  assert.equal(printed.recipients[0].name, "Quinn Student");
  assert.ok(
    renderCertificates({ ...printed, kind: "attendance" }).includes(
      "Quinn Student attended Sample meeting.",
    ),
  );
  await assert.rejects(
    da.certificates.forPrint(stranger, "ed-a", "attendance", "reg-in"),
    NotFoundError,
  );
  assert.ok((await da.certificates.mine(author)).some((c) => c.kind === "attendance"));
  assert.ok(!(await da.certificates.mine(stranger)).some((c) => c.kind === "attendance"));
  // Without its wording, the certificate of attendance cannot be printed, like the others.
  await da.certificates.save(chair, "ed-a", { ...settings, attendanceText: "", released: true });
  await assert.rejects(da.certificates.forPrint(chair, "ed-a", "attendance"), ValidationError);
  assert.ok(!(await da.certificates.mine(author)).some((c) => c.kind === "attendance"));
});

test("a reviewer sees the topic, level, preference and competition; a meeting can hide the authors", async () => {
  await assert.rejects(da.reviewFacts.forAssignment(stranger, "ra-1"), ForbiddenError);
  await assert.rejects(da.reviewFacts.forAssignment(chair, "ra-1"), ForbiddenError);
  const shown = await da.reviewFacts.forAssignment(reviewer, "ra-1");
  assert.equal(shown.topic, "Sample topic");
  assert.equal(shown.level, "undergraduate");
  assert.equal(shown.preference, "poster");
  assert.equal(shown.inCompetition, true);
  assert.deepEqual(
    shown.people.authors.map((a) => a.lastName),
    ["Student", "Mentor"],
  );
  assert.deepEqual(shown.people.institutions, ["Sample University"]);
  assert.equal(shown.people.mentor, "Pat Mentor");

  await assert.rejects(
    da.editionOptions.save(chair, "ed-a", { hideAuthorsFromReviewers: true, listNote: "" }),
    ForbiddenError,
  );
  await da.editionOptions.save(admin, "ed-a", { hideAuthorsFromReviewers: true, listNote: "" });
  const hidden = await da.reviewFacts.forAssignment(reviewer, "ra-1");
  assert.equal(hidden.people.hidden, true);
  assert.deepEqual(hidden.people.authors, []);
  assert.deepEqual(hidden.people.institutions, []);
  assert.equal(hidden.people.mentor, null);
  assert.equal(hidden.topic, "Sample topic");
  // Another reviewer of the same meeting cannot open an assignment that is not theirs.
  const other = { userId: "u-rev2", grants: [{ role: "reviewer", editionId: "ed-a" }] } as Actor;
  await assert.rejects(da.reviewFacts.forAssignment(other, "ra-1"), ForbiddenError);
  // The reviewer's list carries no author, institution or mentor at all.
  const [listed] = await da.reviews.listAssignedAll(reviewer);
  assert.ok(listed);
  assert.ok(!JSON.stringify(listed).includes("Student"));
  await da.editionOptions.save(admin, "ed-a", { hideAuthorsFromReviewers: false, listNote: "" });
});

test("a meeting's abstracts list note is set on its page and shown with the list", async () => {
  await assert.rejects(
    da.editionOptions.save(admin, "ed-a", {
      hideAuthorsFromReviewers: false,
      listNote: "x".repeat(501),
    }),
    ValidationError,
  );
  await da.editionOptions.save(admin, "ed-a", {
    hideAuthorsFromReviewers: false,
    listNote: "  Titles only.  ",
  });
  const edition = await da.editions.getById(admin, "ed-a");
  assert.equal(publicEditionSummary(edition).listNote, "Titles only.");
  await da.editionOptions.save(admin, "ed-a", { hideAuthorsFromReviewers: false, listNote: "" });
  assert.equal(publicEditionSummary(await da.editions.getById(admin, "ed-a")).listNote, null);
});

test("a settings form opened before another save is refused", async () => {
  await da.settings.update(admin, { tagline: "First" });
  const seen = await da.settings.savedAt();
  await new Promise((done) => setTimeout(done, 5));
  await da.settings.update(admin, { tagline: "Second", basedOn: seen });
  await assert.rejects(
    da.settings.update(admin, { tagline: "Stale", basedOn: seen }),
    /saved by someone else/,
  );
  assert.equal((await da.settings.get()).tagline, "Second");
});

test("the refund rule is a setting, and registration asks for no ticked agreement", async () => {
  await assert.rejects(
    da.settings.update(chair, { refundsEndAtEarlyDeadline: false }),
    ForbiddenError,
  );
  assert.equal((await da.settings.get()).refundsEndAtEarlyDeadline, true);

  const early = new Date(Date.UTC(2027, 0, 1));
  const fees = [{ kind: "attendance" as const, earlyUntil: early, active: true }];
  assert.deepEqual(refundsEndAt({ refundsEndAtEarlyDeadline: true }, fees), early);
  assert.equal(refundsEndAt({ refundsEndAtEarlyDeadline: false }, fees), null);

  await db
    .prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-reg', 'spring-2030', 'Open meeting', 'spring', 2030, 'registration_open', 1, 1)",
    )
    .run();
  const fee = await da.registrationCategories.create(admin, "ed-reg", {
    kind: "attendance",
    label: "Member",
    amountCents: 6000,
    earlyAmountCents: 4000,
    earlyUntil: new Date(Date.now() + 86_400_000),
  });
  const person = (email: string) => ({
    categoryId: fee.id,
    firstName: "Rae",
    lastName: "Sample",
    email,
    photoOk: true,
  });
  const saved = (id: string) =>
    db
      .prepare(
        "SELECT conduct_agreed_at, no_refund_after, refund_policy_agreed_at FROM registration WHERE id = ?",
      )
      .bind(id)
      .first<Record<string, number | null>>();

  // With the refund rule off, no refund date is kept.
  await da.settings.update(admin, { refundsEndAtEarlyDeadline: false });
  const free = await da.registrations.register(stranger, "ed-reg", person("one@example.com"));
  assert.deepEqual(await saved(free.id), {
    conduct_agreed_at: null,
    no_refund_after: null,
    refund_policy_agreed_at: null,
  });

  // With it on, the registration goes through with nothing ticked and keeps the date it was shown.
  await da.settings.update(admin, { refundsEndAtEarlyDeadline: true });
  const dated = await da.registrations.register(stranger, "ed-reg", person("two@example.com"));
  const row = await saved(dated.id);
  assert.ok(row?.no_refund_after);
  assert.equal(row?.conduct_agreed_at, null);
  assert.equal(row?.refund_policy_agreed_at, null);
});

test("the national meetings held in Texas are rows the admin keeps", async () => {
  const seeded = await da.trailNational.list();
  assert.equal(seeded.length, 6);
  assert.deepEqual(seeded[0], {
    id: "national-2023",
    year: 2023,
    city: "Houston",
    name: "ASM Microbe",
  });
  const input = { year: 2033, city: "Austin", name: "Sample Meeting" };
  await assert.rejects(da.trailNational.create(chair, input), ForbiddenError);
  await assert.rejects(da.trailNational.update(chair, "national-2023", input), ForbiddenError);
  await assert.rejects(da.trailNational.remove(chair, "national-2023"), ForbiddenError);
  await assert.rejects(da.trailNational.create(admin, { ...input, city: " " }), ValidationError);
  const made = await da.trailNational.create(admin, input);
  assert.equal((await da.trailNational.list())[0].id, made.id);
  await da.trailNational.update(admin, made.id, { ...input, name: "Renamed" });
  assert.equal((await da.trailNational.list())[0].name, "Renamed");
  await da.trailNational.remove(admin, made.id);
  assert.equal((await da.trailNational.list()).length, 6);
});

test("an author deletes only a draft of their own", async () => {
  await assert.rejects(da.abstracts.deleteOwnDraft(stranger, "a-draft"), ForbiddenError);
  await assert.rejects(da.abstracts.deleteOwnDraft(author, "a-sent"), ValidationError);
  await assert.rejects(da.abstracts.deleteOwnDraft(author, "no-such"), NotFoundError);
  await da.abstracts.deleteOwnDraft(author, "a-draft");
  const gone = await db
    .prepare(
      "SELECT (SELECT count(*) FROM abstract WHERE id = 'a-draft') AS abstracts, (SELECT count(*) FROM author WHERE abstract_id = 'a-draft') AS authors",
    )
    .first<{ abstracts: number; authors: number }>();
  assert.deepEqual(gone, { abstracts: 0, authors: 0 });
  assert.ok(await db.prepare("SELECT id FROM abstract WHERE id = 'a-sent'").first());
});

test("every printed document is US Letter", () => {
  assert.ok(printPage({ title: "t", css: "", body: "" }).includes("@page { size: letter;"));
  assert.ok(
    printPage({ title: "t", css: "", body: "", landscape: true }).includes(
      "@page { size: letter landscape;",
    ),
  );
  const book = printBaseStyles("Sample meeting");
  assert.ok(book.includes("size: letter;") && book.includes("height: 11in"));
  assert.ok(!/A4|297mm/.test(book));
});

test("the footer lists every section once, Privacy apart, and the admin's extra links last", () => {
  const own = [
    { label: "Awards", url: "/awards" },
    { label: "Newsletter", url: "https://example.org/news" },
  ];
  const { columns, legal } = footerColumns(own, "https://facebook.com/groups/1");
  assert.deepEqual(
    columns.map((c) => c.heading),
    ["Attend", "Honors", "Explore", "Connect"],
  );
  const urls = columns.flatMap((c) => c.links.map((l) => l.url));
  assert.equal(new Set(urls).size, urls.length);
  assert.equal(legal.url, "/privacy");
  assert.ok(!urls.includes("/privacy"));
  assert.deepEqual(
    columns.at(-1)?.links.map((l) => l.url),
    [
      "/branch-officers",
      "/contact",
      "/accessibility",
      "https://facebook.com/groups/1",
      "https://example.org/news",
    ],
  );
});

test("a span of years reads one way everywhere", () => {
  assert.equal(yearRange(2023, 2025), "2023–2025");
  assert.equal(yearRange("2021", "2022"), "2021–2022");
  assert.equal(yearRange(2024, 2024), "2024");
  assert.equal(yearRange("2011-2012", "2026-2027"), "2011–2012 to 2026–2027");
  assert.equal(yearRange(null, "2020"), "");
  assert.equal(formatYears("2023-24"), "2023–24");
  assert.equal(formatYears("1971"), "1971");
});
