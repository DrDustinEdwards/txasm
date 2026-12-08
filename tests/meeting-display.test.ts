import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { dateRange, groupByDecade, venueLine } from "../app/lib/meeting-display";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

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
