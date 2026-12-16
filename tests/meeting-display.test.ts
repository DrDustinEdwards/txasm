import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  abstractsLabel,
  belongsTo,
  dateRange,
  documentOnlyMeetings,
  groupByTopic,
  listAbstractsLink,
  listMeetingName,
  meetingDocs,
  venueLine,
} from "../app/lib/meeting-display";

// Noon UTC is the same calendar day in Central; a midnight-UTC start would read as the evening before.
const d = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe("dateRange", () => {
  it("writes a range inside one month", () => {
    assert.equal(dateRange(d("2026-03-26"), d("2026-03-28")), "March 26–28, 2026");
  });
  it("writes a range across months and years", () => {
    assert.equal(dateRange(d("2016-03-31"), d("2016-04-02")), "March 31 – April 2, 2016");
    assert.equal(
      dateRange(d("2025-12-30"), d("2026-01-01")),
      "December 30, 2025 – January 1, 2026",
    );
  });
  it("writes one day, or nothing", () => {
    assert.equal(dateRange(d("2026-03-26"), null), "March 26, 2026");
    assert.equal(dateRange(d("2026-03-26"), d("2026-03-26")), "March 26, 2026");
    assert.equal(dateRange(null, null), "");
  });
});

describe("dateRange in Central time", () => {
  it("reads a late-evening Central start as that day, not the next UTC day", () => {
    assert.equal(dateRange(new Date("2026-03-27T03:30:00Z"), null), "March 26, 2026");
  });
  it("reads a midnight-UTC instant as the evening before", () => {
    assert.equal(dateRange(new Date("2026-03-26T00:00:00Z"), null), "March 25, 2026");
  });
});

describe("venueLine", () => {
  it("joins what is present", () => {
    assert.equal(
      venueLine("Mt. Lebanon Camps", "Cedar Hill, TX"),
      "Mt. Lebanon Camps, Cedar Hill, TX",
    );
    assert.equal(venueLine(null, " Houston, TX "), "Houston, TX");
    assert.equal(venueLine(null, null), "");
  });
});

describe("meetingDocs", () => {
  const meeting = (season: "spring" | "fall", year: number) => ({
    slug: `${season}-${year}`,
    season,
    year,
  });
  const doc = (
    slug: string,
    category: "program" | "abstract_book",
    at: { editionSlug?: string; season?: "spring" | "fall"; year?: number },
  ) => ({
    slug,
    category,
    editionSlug: at.editionSlug ?? null,
    season: at.season ?? null,
    year: at.year ?? null,
  });

  it("gives each meeting its program (built before printed) and its abstract book", () => {
    const docs = meetingDocs(
      [meeting("fall", 2025), meeting("fall", 2010), meeting("fall", 2006), meeting("fall", 2014)],
      new Set(["fall-2025"]),
      [
        doc("fall-2025-program", "program", { season: "fall", year: 2025 }),
        doc("fall-2010-program", "program", { season: "fall", year: 2010 }),
        doc("fall-1967-program", "program", { season: "fall", year: 1967 }),
        doc("fall-2010-abstract-book", "abstract_book", { season: "fall", year: 2010 }),
        doc("fall-2006-abstract-book", "abstract_book", { season: "fall", year: 2006 }),
      ],
    );
    assert.equal(docs["fall-2025"]?.program?.href, "/meetings/fall-2025/program");
    assert.equal(docs["fall-2025"]?.book, undefined);
    assert.equal(docs["fall-2010"]?.program?.href, "/archive/programs/fall-2010-program");
    assert.equal(docs["fall-2010"]?.book?.href, "/archive/abstract-books/fall-2010-abstract-book");
    assert.equal(docs["fall-2006"]?.program, undefined);
    assert.equal(docs["fall-2006"]?.book?.label, "Abstract Book");
    assert.equal(docs["fall-2014"], undefined);
    assert.equal(docs["constructor"], undefined);
  });

  it("follows the meeting a document is linked to, whatever its slug says", () => {
    const docs = meetingDocs([meeting("spring", 2027), meeting("fall", 2027)], new Set(), [
      // Linked to the spring meeting and named anything: the spring meeting's.
      doc("spring-2027-printed-program", "program", { editionSlug: "spring-2027" }),
      // Named for the fall meeting but linked to the spring one: still the spring meeting's, never the fall's.
      doc("fall-2027-abstract-book", "abstract_book", {
        editionSlug: "spring-2027",
        season: "fall",
        year: 2027,
      }),
    ]);
    assert.equal(
      docs["spring-2027"]?.program?.href,
      "/archive/programs/spring-2027-printed-program",
    );
    assert.equal(
      docs["spring-2027"]?.book?.href,
      "/archive/abstract-books/fall-2027-abstract-book",
    );
    assert.equal(docs["fall-2027"], undefined);
  });

  it("names a meeting known only from an archive file by its season and year", () => {
    const docs = [
      doc("old-printed-program", "program", { season: "fall", year: 1967 }),
      doc("spring-2010-program", "program", { season: "spring", year: 2010 }),
      // Linked to a meeting not in the list (a draft one): no meeting is made up for it.
      doc("draft-book", "abstract_book", { editionSlug: "fall-2030", season: "fall", year: 2030 }),
    ];
    assert.deepEqual(documentOnlyMeetings([meeting("spring", 2010)], docs), [
      meeting("fall", 1967),
    ]);
    assert.ok(belongsTo(docs[1]!, meeting("spring", 2010)));
    assert.ok(!belongsTo(docs[2]!, meeting("fall", 2030 + 1)));
  });
});

describe("groupByTopic", () => {
  it("groups by first appearance and keeps untopiced abstracts together", () => {
    const groups = groupByTopic([
      { topic: "B" },
      { topic: null },
      { topic: "A" },
      { topic: "B" },
      { topic: null },
    ]);
    assert.deepEqual(
      groups.map((g) => [g.topic, g.abstracts.length]),
      [
        ["B", 2],
        [null, 2],
        ["A", 1],
      ],
    );
  });
});

describe("abstractsLabel", () => {
  it("says one abstract in the singular", () => {
    assert.equal(abstractsLabel(1), "1 abstract");
    assert.equal(abstractsLabel(161), "161 abstracts");
  });
});

describe("the Meetings list wording", () => {
  it("names a meeting by year and season, without the word Meeting", () => {
    assert.equal(listMeetingName(2026, "fall"), "2026 Fall");
    assert.equal(listMeetingName(1999, "spring"), "1999 Spring");
  });
  it("capitalizes the abstracts link and keeps the count", () => {
    assert.equal(listAbstractsLink(161), "161 Abstracts");
    assert.equal(listAbstractsLink(1), "1 Abstract");
  });
});
