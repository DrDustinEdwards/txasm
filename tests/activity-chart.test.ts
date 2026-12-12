import { test } from "node:test";
import assert from "node:assert/strict";
import { activityChart, closingMarks } from "../app/lib/activity-chart";

const DAY = 86_400_000;
// Noon Central in January (UTC-6), so a day's time never sits near a day boundary.
const noon = (day: string) => Date.parse(`${day}T18:00:00Z`);

test("nothing yet draws no chart, and nothing after now counts", () => {
  const input = { what: "Registrations", opensAt: null, marks: [], now: noon("2027-01-10") };
  assert.equal(activityChart({ ...input, times: [] }), null);
  assert.equal(activityChart({ ...input, times: [noon("2027-01-12")] }), null);
});

test("it adds up by Central day, from the opening day, and leaves days ahead empty", () => {
  const chart = activityChart({
    what: "Registrations",
    times: [noon("2027-01-04"), noon("2027-01-04"), noon("2027-01-06")],
    opensAt: noon("2027-01-03"),
    marks: [{ at: noon("2027-01-13"), label: "Registration closes" }],
    now: noon("2027-01-08"),
  })!;
  const rows = chart.options.data.map((r) => [r.day.toISOString().slice(0, 10), r.total]);
  assert.deepEqual(rows, [
    ["2027-01-03", 0],
    ["2027-01-04", 2],
    ["2027-01-05", 2],
    ["2027-01-06", 3],
    ["2027-01-07", 3],
    ["2027-01-08", 3],
    ["2027-01-09", null],
    ["2027-01-10", null],
    ["2027-01-11", null],
    ["2027-01-12", null],
    ["2027-01-13", null],
    // Room for the marker's label to the right of its line.
    ["2027-01-14", null],
    ["2027-01-15", null],
    ["2027-01-16", null],
  ]);
  assert.equal(chart.options.markers?.length, 1);
});

test("a late-evening Central sign-up lands on its Central day, not the next UTC day", () => {
  // 11 p.m. Central on the 4th is 05:00 UTC on the 5th.
  const chart = activityChart({
    what: "Registrations",
    times: [Date.parse("2027-01-05T05:00:00Z")],
    opensAt: null,
    marks: [],
    now: noon("2027-01-05"),
  })!;
  assert.deepEqual(
    chart.options.data.map((r) => [r.day.toISOString().slice(0, 10), r.total]),
    [
      ["2027-01-04", 1],
      ["2027-01-05", 1],
    ],
  );
});

test("the finding states the total, the last week and the next closing date from the same numbers", () => {
  const now = noon("2027-01-20");
  const chart = activityChart({
    what: "Abstracts",
    times: [noon("2027-01-01"), noon("2027-01-15"), noon("2027-01-19")],
    opensAt: null,
    marks: [{ at: now + 3 * DAY, label: "Abstracts due" }],
    now,
  })!;
  assert.equal(
    chart.finding,
    "3 abstracts so far, 2 in the last 7 days. Abstracts due in 3 days, Jan 23.",
  );
  assert.equal(chart.options.alt, chart.finding);
});

test("one abstract is singular, and a closing date more than four months out is left off", () => {
  const now = noon("2027-01-20");
  const chart = activityChart({
    what: "Abstracts",
    times: [noon("2027-01-19")],
    opensAt: null,
    marks: [{ at: now + 200 * DAY, label: "Abstracts due" }],
    now,
  })!;
  assert.equal(chart.finding, "1 abstract so far, 1 in the last 7 days.");
  assert.equal(chart.options.markers?.length, 0);
});

test("only a meeting's own closing dates are marked", () => {
  const closes = new Date("2027-03-01T00:00:00Z");
  assert.deepEqual(closingMarks({ registrationClosesAt: closes, submissionDeadline: null }), {
    registrations: [{ at: closes.getTime(), label: "Registration closes" }],
    abstracts: [],
  });
});
