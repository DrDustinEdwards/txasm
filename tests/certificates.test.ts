import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Miniflare } from "miniflare";
import { type Actor, ForbiddenError, NotFoundError, ValidationError } from "../app/lib/data-access";
import {
  CERTIFICATE_LIMITS,
  certificateReady,
  signersSet,
} from "../app/lib/data-access/certificates";
import type { AwardFace } from "../app/lib/data-access/certificate-awards";
import { fromDescription } from "../app/lib/award-competition";
import { renderCertificates } from "../app/lib/certificate-html";
import { fillWording } from "../app/lib/print-page";
import { fitBlock, fitSize } from "../app/lib/award-certificate-html";
import { awardNameParts, awardPlaceWords } from "../app/lib/certificate-wording";
import { openTestData } from "./d1";

// Certificates: the chair writes the wording and prints any; a person prints only their own, once the chair released them.
// A scenario: the cases run in order on one database, each starting from what the cases before it left, so run the
// file whole (a single case run alone with --test-name-pattern or .only starts from an empty meeting).
let mf: Miniflare;
let da: Awaited<ReturnType<typeof openTestData>>["da"];
const chair: Actor = { userId: "u-chair", grants: [{ role: "chair", editionId: "ed-c" }] } as Actor;
const other: Actor = { userId: "u-other", grants: [{ role: "chair", editionId: "ed-d" }] } as Actor;
const ann: Actor = { userId: "u-ann", grants: [] } as Actor;
const bea: Actor = { userId: "u-bea", grants: [] } as Actor;
const wording = {
  presentationHeading: "Certificate of Presentation",
  presentationText: "{name} presented {title} at {meeting}.",
  awardHeading: "Award",
  awardText: "{name} won {award}, {placement}.",
  attendanceHeading: "",
  attendanceText: "",
  signer1Name: "",
  signer1Title: "",
  signer2Name: "",
  signer2Title: "",
  released: false,
};

before(async () => {
  ({ mf, da } = await openTestData());
  const db = await mf.getD1Database("DB");
  const user = (id: string, email: string) =>
    db
      .prepare("INSERT INTO user (id, email, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)")
      .bind(id, email, id);
  await db.batch([
    user("u-chair", "chair@example.com"),
    user("u-other", "other@example.com"),
    user("u-ann", "ann@example.com"),
    user("u-bea", "bea@example.com"),
    db.prepare(
      "INSERT INTO edition (id, slug, name, season, year, status, created_at, updated_at) VALUES ('ed-c', 'spring-2027', 'Sample meeting', 'spring', 2027, 'complete', 1, 1), ('ed-d', 'fall-2027', 'Other meeting', 'fall', 2027, 'complete', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO abstract (id, edition_id, submitter_id, title, status, code, created_at, updated_at) VALUES ('a1', 'ed-c', 'u-ann', 'Ann <b>work</b>', 'accepted', 'A1', 1, 1), ('a2', 'ed-c', 'u-bea', 'Bea work', 'accepted', 'A2', 1, 1), ('a3', 'ed-c', 'u-bea', 'Turned down', 'rejected', 'A3', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO author (id, abstract_id, first_name, last_name, email, ordinal, is_presenting, created_at) VALUES ('au1', 'a1', 'Ann', 'Alder', 'ann@example.com', 1, 1, 1), ('au2', 'a2', 'Bea', 'Bell', 'bea@example.com', 1, 1, 1), ('au3', 'a3', 'Rex', 'Reject', 'rex@example.com', 1, 1, 1)",
    ),
    db.prepare(
      "INSERT INTO award (id, slug, name, created_at, updated_at) VALUES ('aw', 'best', 'Best Poster', 1, 1)",
    ),
    db.prepare(
      "INSERT INTO award_recipient (id, award_id, edition_id, year, placement, person_name, abstract_id, sort_order, created_at, updated_at) VALUES ('ar1', 'aw', 'ed-c', '2027', '1st', 'Bea Bell', 'a2', 1, 1, 1)",
    ),
  ]);
});

after(async () => {
  await mf.dispose();
});

test("settings and printing belong to the meeting's chair", async () => {
  await assert.rejects(da.certificates.save(other, "ed-c", wording), ForbiddenError);
  await assert.rejects(da.certificates.settings(ann, "ed-c"), ForbiddenError);
  await assert.rejects(da.certificates.list(other, "ed-c"), ForbiddenError);
  await assert.rejects(da.certificates.forPrint(ann, "ed-c", "presentation"), ForbiddenError);
});

test("nothing prints until the wording is set, and an empty signer is allowed", async () => {
  const blank = await da.certificates.settings(chair, "ed-c");
  assert.equal(certificateReady(blank, "presentation"), false);
  assert.equal(signersSet(blank), false);
  await assert.rejects(da.certificates.forPrint(chair, "ed-c", "presentation"), ValidationError);
  await da.certificates.save(chair, "ed-c", wording);
  const saved = await da.certificates.settings(chair, "ed-c");
  assert.equal(certificateReady(saved, "presentation"), true);
  assert.equal(signersSet(saved), false);
});

test("a field over its limit is refused", async () => {
  await assert.rejects(
    da.certificates.save(chair, "ed-c", { ...wording, signer1Name: "x".repeat(101) }),
    ValidationError,
  );
  for (const awardText of ["x".repeat(401), "line\n".repeat(7) + "end"]) {
    await assert.rejects(
      da.certificates.save(chair, "ed-c", { ...wording, awardText }),
      (error) => error instanceof ValidationError && /award text/.test(error.message),
    );
  }
});

test("wording with a word in braces the certificate cannot fill is refused, and the allowed ones are named", async () => {
  await assert.rejects(
    da.certificates.save(chair, "ed-c", { ...wording, presentationText: "Presented by {nmae}" }),
    (error) =>
      error instanceof ValidationError && /\{nmae\}.*\{name\}, \{title\}/.test(error.message),
  );
  // {award} belongs to an award certificate, not a presentation one.
  await assert.rejects(
    da.certificates.save(chair, "ed-c", { ...wording, presentationHeading: "For {award}" }),
    ValidationError,
  );
  // Nothing was written: the saved wording is still the last good one.
  assert.equal(
    (await da.certificates.settings(chair, "ed-c")).presentationText,
    wording.presentationText,
  );
});

test("the chair prints one certificate for each presenter of an accepted abstract", async () => {
  const all = await da.certificates.forPrint(chair, "ed-c", "presentation");
  assert.deepEqual(all.recipients.map((r) => r.name).sort(), ["Ann Alder", "Bea Bell"]);
  const awards = await da.certificates.forPrint(chair, "ed-c", "award");
  assert.deepEqual(
    awards.recipients.map((r) => r.name),
    ["Bea Bell"],
  );
  await assert.rejects(
    da.certificates.forPrint(chair, "ed-c", "presentation", "nobody"),
    NotFoundError,
  );
});

test("a person gets only their own, and only after release", async () => {
  const [annCert] = (await da.certificates.list(chair, "ed-c")).presentations.filter(
    (r) => r.name === "Ann Alder",
  );
  assert.deepEqual(await da.certificates.mine(ann), []);
  await assert.rejects(
    da.certificates.forPrint(ann, "ed-c", "presentation", annCert.key),
    ForbiddenError,
  );
  await da.certificates.save(chair, "ed-c", { ...wording, released: true });
  const printed = await da.certificates.forPrint(ann, "ed-c", "presentation", annCert.key);
  assert.equal(printed.recipients[0].name, "Ann Alder");
  await assert.rejects(da.certificates.forPrint(ann, "ed-c", "presentation"), ForbiddenError);
  await assert.rejects(
    da.certificates.forPrint(bea, "ed-c", "presentation", annCert.key),
    NotFoundError,
  );
  assert.deepEqual(
    (await da.certificates.mine(ann)).map((c) => c.kind),
    ["presentation"],
  );
});

test("the winner of an award gets the award certificate and their presentation", async () => {
  const mine = await da.certificates.mine(bea);
  assert.deepEqual(mine.map((c) => c.kind).sort(), ["award", "presentation"]);
  assert.equal((await da.certificates.mine(chair)).length, 0);
});

test("a co-presenter who is not the named winner gets no award certificate", async () => {
  const db = await mf.getD1Database("DB");
  await db
    .prepare(
      "INSERT INTO award_recipient (id, award_id, edition_id, year, placement, person_name, abstract_id, sort_order, created_at, updated_at) VALUES ('ar2', 'aw', 'ed-c', '2027', '2nd', 'Zed Zane', 'a1', 2, 1, 1)",
    )
    .run();
  try {
    assert.deepEqual(
      (await da.certificates.mine(ann)).map((c) => c.kind),
      ["presentation"],
    );
  } finally {
    await db.prepare("DELETE FROM award_recipient WHERE id = 'ar2'").run();
  }
});

test("what a certificate is for is plain words wherever a person typed it", async () => {
  const db = await mf.getD1Database("DB");
  const typed = '<img src=x> <a href="https://example.com/">Sign in</a>';
  await db.batch([
    db.prepare(
      "INSERT INTO registration_category (id, edition_id, kind, label, amount_cents, created_at) VALUES ('fee-c', 'ed-c', 'attendance', 'Student', 0, 1)",
    ),
    db
      .prepare(
        "INSERT INTO registration (id, edition_id, registered_by_id, category_id, category_label, first_name, last_name, email, institution, total_cents, status, payment_status, checked_in_at, created_at, updated_at) VALUES ('reg-c', 'ed-c', 'u-ann', 'fee-c', 'Student', 'Ann', 'Alder', 'ann@example.com', ?, 0, 'active', 'waived', 1, 1, 1)",
      )
      .bind(typed),
    db.prepare("UPDATE award_recipient SET placement = ? WHERE id = 'ar1'").bind(typed),
    // Attendance certificates wait for the meeting to start.
    db.prepare("UPDATE edition SET meeting_starts_at = 1 WHERE id = 'ed-c'"),
  ]);
  try {
    const listed = await da.certificates.list(chair, "ed-c");
    for (const detail of [listed.attendance[0].detail, listed.awards[0].detail]) {
      assert.doesNotMatch(detail, /<(img|a)\b/);
      assert.match(detail, /&lt;img src=x&gt;/);
    }
    // An abstract's title is the one part that is rich text, kept as the author marked it.
    assert.equal(listed.presentations[0].detail, "Ann <b>work</b>");
  } finally {
    await db.batch([
      db.prepare("DELETE FROM registration WHERE id = 'reg-c'"),
      db.prepare("DELETE FROM registration_category WHERE id = 'fee-c'"),
      db.prepare("UPDATE award_recipient SET placement = '1st' WHERE id = 'ar1'"),
      db.prepare("UPDATE edition SET meeting_starts_at = NULL WHERE id = 'ed-c'"),
    ]);
  }
});

test("unreleasing takes the person's access back", async () => {
  await da.certificates.save(chair, "ed-c", { ...wording, released: false });
  assert.deepEqual(await da.certificates.mine(ann), []);
  await da.certificates.save(chair, "ed-c", { ...wording, released: true });
});

test("the page fills the wording, escapes it, and leaves off a blank signer", async () => {
  assert.equal(
    fillWording("Hi {name} {nope}", { name: "<i>A</i>" }),
    "Hi &lt;i&gt;A&lt;/i&gt; {nope}",
  );
  assert.equal(
    fillWording("{constructor} {toString}", {}),
    "{constructor} {toString}",
    "an object's inherited names are not placeholders",
  );
  // An abstract's title is stored sanitized HTML: its organism names and exponents print as written.
  assert.equal(
    fillWording("{title}", { title: "<em>E. coli</em> at 10<sup>8</sup> <script>x</script>" }),
    "<em>E. coli</em> at 10<sup>8</sup>",
  );
  const { settings, recipients } = await da.certificates.forPrint(chair, "ed-c", "presentation");
  const none = renderCertificates({
    settings,
    kind: "presentation",
    meeting: "Sample meeting",
    recipients,
  });
  // A title is stored as markup; the certificate prints its words, not its tags.
  assert.ok(none.includes("Ann Alder") && none.includes("presented Ann work"));
  assert.ok(!none.includes("&lt;b&gt;"));
  assert.ok(!none.includes('class="signers"'));
  const signed = renderCertificates({
    settings: { ...settings, signer1Name: "Pat President", signer1Title: "President" },
    kind: "presentation",
    meeting: "Sample meeting",
    recipients,
  });
  assert.ok(signed.includes("Pat President") && signed.includes("President</div>"));
});

test("an award certificate prints with the branch's wording and the president's name when nothing is typed", async () => {
  const db = await mf.getD1Database("DB");
  await db.batch([
    db.prepare(
      "INSERT INTO branch_officer (id, section, role, name, sort_order, term_start, term_end, created_at, updated_at) VALUES ('bo1', 'officer', 'President-Elect', 'Next Person', 0, 2025, 2027, 1, 1), ('bo2', 'officer', 'President', 'Pat Sample', 1, 2025, 2027, 1, 1), ('bo3', 'past', 'President', 'Old Person', 0, 2023, 2025, 1, 1), ('bo4', 'past', 'President', 'No Years', 0, NULL, NULL, 1, 1)",
    ),
    db.prepare("UPDATE abstract SET level = 'graduate', format = 'oral' WHERE id = 'a2'"),
    db.prepare(
      "UPDATE award SET name = 'Sample Award', for_students = 1, description = 'Recognizes outstanding Oral Presentation of Graduate Student research in Medical Microbiology.' WHERE id = 'aw'",
    ),
  ]);
  await da.certificates.save(chair, "ed-c", { ...wording, awardHeading: "", awardText: "" });
  const print = await da.certificates.forPrint(chair, "ed-c", "award");
  const html = renderCertificates({ ...print, kind: "award" });
  for (const words of [
    "First Place",
    "Medical Microbiology",
    "Certificate of Outstanding Scientific",
    "Bea Bell",
    "for an oral presentation given by a Graduate Student at a State Meeting.",
    "Pat Sample, President",
    ">Sample</span>",
  ]) {
    assert.ok(html.includes(words), words);
  }
  assert.ok(!html.includes("Next Person") && !html.includes("Old Person"));

  // The chair's own signer and topic line replace the defaults.
  await db.prepare("UPDATE award SET category_line = 'General Microbiology' WHERE id = 'aw'").run();
  await da.certificates.save(chair, "ed-c", {
    ...wording,
    awardHeading: "",
    awardText: "{name} gave {presentation} talk.",
    signer1Name: "Lee Example",
    signer1Title: "Chair",
  });
  const typed = renderCertificates({
    ...(await da.certificates.forPrint(chair, "ed-c", "award")),
    kind: "award",
  });
  assert.ok(typed.includes("General Microbiology") && !typed.includes("Medical Microbiology"));
  assert.ok(typed.includes("Bea Bell gave an oral talk."));
  assert.ok(typed.includes("Lee Example, Chair") && !typed.includes("Pat Sample"));
});

test("an award certificate is signed by the president whose term covers the meeting", async () => {
  const db = await mf.getD1Database("DB");
  const signer = async () => (await da.certificates.list(chair, "ed-c")).president;
  const heldAt = (iso: string | null) =>
    db
      .prepare("UPDATE edition SET meeting_starts_at = ? WHERE id = 'ed-c'")
      .bind(iso === null ? null : Date.parse(iso))
      .run();
  // A term runs July 1 to June 30, by the day in Central time.
  await heldAt("2025-07-01T14:00:00Z");
  assert.equal(await signer(), "Pat Sample");
  await heldAt("2025-07-01T03:00:00Z");
  assert.equal(await signer(), "Old Person");
  await heldAt("2025-06-30T00:00:00Z");
  assert.equal(await signer(), "Old Person");
  // No record covers these: before the first term, and after the serving president's ends.
  for (const iso of ["2020-10-01T14:00:00Z", "2027-07-01T14:00:00Z"]) {
    await heldAt(iso);
    assert.equal(await signer(), null, iso);
  }
  assert.equal((await da.certificates.forPrint(chair, "ed-c", "award")).president, null);
  // A serving president with no end year set still covers a later meeting.
  await db.prepare("UPDATE branch_officer SET term_end = NULL WHERE id = 'bo2'").run();
  assert.equal(await signer(), "Pat Sample");
  // With no date, a spring 2027 meeting falls in the term year that began in 2026.
  await db.prepare("UPDATE branch_officer SET term_end = 2027 WHERE id = 'bo2'").run();
  await heldAt(null);
  assert.equal(await signer(), "Pat Sample");
});

test("placements and award names read as the certificate prints them", () => {
  assert.equal(awardPlaceWords("1st"), "First Place");
  assert.equal(awardPlaceWords("2nd"), "Second Place");
  assert.equal(awardPlaceWords("Certificate"), null);
  assert.equal(awardPlaceWords(null), null);
  assert.equal(awardPlaceWords("Honorable Mention"), "Honorable Mention");
  assert.deepEqual(awardNameParts("Sample Person Award"), { title: "Sample Person", award: true });
  // A very long name is set smaller, never wider than its space.
  assert.equal(fitSize("Al Lee", 40, 440), 40);
  assert.ok(fitSize("Maximiliana-Konstantina Wojciechowska-Vasquez de la Fuente", 40, 440) < 20);
});

/** One award certificate, printed for a winner with the fields a case changes. */
const awardPage = (
  change: {
    name?: string;
    award?: Partial<AwardFace>;
    settings?: Partial<typeof wording>;
    president?: string | null;
  } = {},
) =>
  renderCertificates({
    settings: { ...wording, awardHeading: "", awardText: "", ...change.settings, releasedAt: null },
    kind: "award",
    meeting: "Sample meeting",
    president: change.president === undefined ? "Pat Sample" : change.president,
    recipients: [
      {
        key: "k",
        kind: "award",
        name: change.name ?? "Bea Bell",
        detail: "",
        values: {
          name: change.name ?? "Bea Bell",
          award: "Sample Award",
          presentation: "a poster",
          student: "a Graduate Student",
          dates: "March 26, 2027",
        },
        award: {
          name: "Sample Award",
          categoryLine: null,
          place: null,
          presents: true,
          ...change.award,
        },
      },
    ],
  });

test("an award certificate escapes the winner, and prints the date and both signers", () => {
  const html = awardPage({
    name: "Bea <img src=x> Bell",
    settings: { signer1Name: "Lee Example", signer2Name: "Sam Second", signer2Title: "Secretary" },
  });
  assert.ok(html.includes("Bea &lt;img src=x&gt; Bell") && !html.includes("<img src=x>"));
  assert.ok(html.includes("<span>March 26, 2027</span>"));
  assert.ok(html.includes(">Lee Example<") && html.includes(">Sam Second, Secretary<"));
  assert.ok(!html.includes("Pat Sample"));
});

test("a first signer's title with no name is not given to the president", () => {
  const settings = { signer1Title: "Program Chair" };
  const html = awardPage({ settings });
  assert.ok(html.includes("Pat Sample, President") && !html.includes("Program Chair"));
  assert.ok(!awardPage({ settings, president: null }).includes('class="signatures"'));
});

test("an award not given for a presentation says Certificate of Recognition and no sentence", () => {
  const html = awardPage({ award: { presents: false } });
  assert.ok(html.includes(">Certificate of Recognition<"));
  assert.ok(!html.includes("Scientific") && !html.includes("State Meeting"));
  assert.ok(awardPage().includes("for a poster presentation given by a Graduate Student"));
});

test("a linked abstract's format and level come before the award's, and Postdoctoral Fellow is read", async () => {
  const db = await mf.getD1Database("DB");
  const words = async () => {
    const [bell] = (await da.certificates.forPrint(chair, "ed-c", "award")).recipients;
    return [bell.values.presentation, bell.values.student];
  };
  await db.batch([
    db.prepare("UPDATE abstract SET level = 'undergraduate', format = 'poster' WHERE id = 'a2'"),
    db.prepare(
      "UPDATE award SET description = 'Recognizes outstanding Oral Presentation of research by a Postdoctoral Fellow.' WHERE id = 'aw'",
    ),
  ]);
  assert.deepEqual(await words(), ["a poster", "an Undergraduate Student"]);
  await db.prepare("UPDATE award_recipient SET abstract_id = NULL WHERE id = 'ar1'").run();
  assert.deepEqual(await words(), ["an oral", "a Postdoctoral Fellow"]);
  await db.prepare("UPDATE award_recipient SET abstract_id = 'a2' WHERE id = 'ar1'").run();
  assert.equal(fromDescription("Honors mentors of Postdoctoral Fellows.").level, null);
});

test("text is sized by its filled words, so the longest allowed still fits", () => {
  const sizeOf = (html: string, part: string) =>
    Number(new RegExp(`class="${part}" style="font-size:([\\d.]+)pt"`).exec(html)?.[1]);
  assert.equal(sizeOf(awardPage(), "sentence"), 18);
  assert.equal(sizeOf(awardPage(), "achievement"), 28);
  assert.equal(sizeOf(awardPage(), "signature"), 14);
  const longest = (text: string, max: number) => text.repeat(max).slice(0, max);
  const full = awardPage({
    award: { categoryLine: "Medical Microbiology" },
    settings: {
      awardText: longest("microbiology research ", CERTIFICATE_LIMITS.awardText),
      signer1Name: longest("Maximiliana ", CERTIFICATE_LIMITS.signer1Name),
      signer1Title: longest("Program Chair ", CERTIFICATE_LIMITS.signer1Title),
    },
  });
  assert.ok(sizeOf(full, "sentence") >= 9 && sizeOf(full, "signature") >= 8);
  // The words put in the braces count, not the braces.
  const typed = { awardText: "{name} ".repeat(8) };
  assert.ok(
    sizeOf(awardPage({ name: "Maximiliana Wojciechowska", settings: typed }), "sentence") <
      sizeOf(awardPage({ name: "Al Lee", settings: typed }), "sentence"),
  );
  // A word wider than the line, and typed line breaks, take lines too.
  const box = { width: 100, height: 40, leading: 1 };
  assert.ok(fitBlock("m".repeat(60), 20, box) < 10);
  assert.equal(fitBlock("a\nb\nc\nd", 20, box), 10);
});
