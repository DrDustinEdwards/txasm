import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  dateRange,
  groupByDecade,
  groupByTopic,
  programLinks,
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

describe("groupByDecade", () => {
  it("keeps order and starts a group at each decade", () => {
    const groups = groupByDecade([{ year: 2021 }, { year: 2020 }, { year: 2019 }, { year: 2006 }]);
    assert.deepEqual(
      groups.map((g) => [g.decade, g.meetings.length]),
      [
        [2020, 2],
        [2010, 1],
        [2000, 1],
      ],
    );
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

describe("programLinks", () => {
  it("prefers a built program, then a program PDF, then the abstract book, else nothing", () => {
    const links = programLinks(
      ["fall-2025", "fall-2010", "fall-2006", "fall-2014"],
      new Set(["fall-2025"]),
      [{ slug: "fall-2025-program" }, { slug: "fall-2010-program" }],
      [{ slug: "fall-2010-abstract-book" }, { slug: "fall-2006-abstract-book" }],
    );
    assert.equal(links["fall-2025"]?.label, "Program");
    assert.equal(links["fall-2025"]?.href, "/meetings/fall-2025/program");
    assert.equal(links["fall-2010"]?.label, "Program (PDF)");
    assert.equal(links["fall-2006"]?.label, "Abstract book (PDF)");
    assert.equal(links["fall-2014"], undefined);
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
