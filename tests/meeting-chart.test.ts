import { test } from "node:test";
import assert from "node:assert/strict";
import { barChart } from "enarratio/lite/bar";
import {
  abstractMixChart,
  MIN_MEETINGS,
  POSTER,
  TALK,
} from "../app/lib/meeting-chart";
import type { AbstractMix } from "../app/lib/data-access/editions";

const mix = (
  year: number,
  season: "spring" | "fall",
  oral: number,
  poster: number,
): AbstractMix => ({
  slug: `${season}-${year}`,
  year,
  season,
  oral,
  poster,
});

test("a chart needs a few meetings with abstracts, and a meeting with none does not count", () => {
  const two = [mix(2024, "spring", 9, 79), mix(2024, "fall", 10, 118)];
  assert.equal(abstractMixChart(two), null);
  assert.equal(abstractMixChart([...two, mix(2025, "spring", 0, 0)]), null);
  assert.equal(MIN_MEETINGS, 3);
});

test("meetings run oldest first, a year's spring before its fall, each stacked talk then poster", () => {
  const chart = abstractMixChart([
    mix(2025, "spring", 14, 78),
    mix(2024, "fall", 10, 118),
    mix(2024, "spring", 9, 79),
  ])!;
  assert.deepEqual(chart.options.xDomain, [
    "Spring 2024",
    "Fall 2024",
    "Spring 2025",
  ]);
  assert.deepEqual(chart.options.seriesDomain, [TALK, POSTER]);
  assert.deepEqual(chart.options.data.slice(0, 2), [
    { meeting: "Spring 2024", format: TALK, count: 9 },
    { meeting: "Spring 2024", format: POSTER, count: 79 },
  ]);
});

test("the finding is one short line: the total and the span of meetings", () => {
  const chart = abstractMixChart([
    mix(2024, "spring", 9, 79),
    mix(2024, "fall", 10, 118),
    mix(2025, "spring", 14, 78),
  ])!;
  assert.equal(chart.meetings, 3);
  assert.equal(
    chart.finding,
    "308 accepted abstracts, Spring 2024 to Spring 2025.",
  );
  assert.equal(chart.options.alt, chart.finding);
});

test("the drawn chart shows its Sound and Download controls as icons", () => {
  const chart = abstractMixChart([
    mix(2024, "spring", 9, 79),
    mix(2024, "fall", 10, 118),
    mix(2025, "spring", 14, 78),
  ])!;
  const html = barChart({ ...chart.options, width: 640, height: 320 });
  for (const name of ["Sound", "Download"]) {
    assert.match(
      html,
      new RegExp(
        `<svg[^>]*enarratio-icon(?:(?!</svg>).)*</svg><span class="enarratio-label">${name}<`,
        "s",
      ),
    );
  }
});
