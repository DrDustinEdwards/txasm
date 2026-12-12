import type { BarChartOptions } from "enarratio/lite/bar";
import type { AbstractMix } from "./data-access/editions";
import { SEASONS, SEASON_LABELS } from "./vocab";

// The chart on the Meetings page: accepted abstracts at each meeting, stacked by how each was presented. Pure, so the
// words and the numbers are tested without a page. The meetings with no abstract record are left out, and the chart says so.

export const TALK = "Talk";
export const POSTER = "Poster";

/** At least this many meetings with abstracts before a chart says more than the list under it. */
export const MIN_MEETINGS = 3;

type Row = { meeting: string; format: string; count: number };

const label = (m: Pick<AbstractMix, "year" | "season">) => `${SEASON_LABELS[m.season]} ${m.year}`;

/** Oldest first, a year's spring meeting before its fall one. */
const oldestFirst = (a: AbstractMix, b: AbstractMix) =>
  a.year - b.year || SEASONS.indexOf(a.season) - SEASONS.indexOf(b.season);

export interface MixChart {
  options: Omit<BarChartOptions<Row>, "width" | "height">;
  meetings: number;
  finding: string;
}

/** The chart's options, or null when there are too few meetings with abstracts to draw one. */
export function abstractMixChart(mix: readonly AbstractMix[]): MixChart | null {
  const meetings = mix.filter((m) => m.oral + m.poster > 0).sort(oldestFirst);
  if (meetings.length < MIN_MEETINGS) return null;
  const rows: Row[] = meetings.flatMap((m) => [
    { meeting: label(m), format: TALK, count: m.oral },
    { meeting: label(m), format: POSTER, count: m.poster },
  ]);
  const total = (m: AbstractMix) => m.oral + m.poster;
  const biggest = meetings.reduce((best, m) => (total(m) > total(best) ? m : best));
  const all = meetings.reduce((sum, m) => sum + total(m), 0);
  const posters = meetings.reduce((sum, m) => sum + m.poster, 0);
  const posterShare = Math.round((posters / all) * 100);
  const first = meetings[0]!;
  const last = meetings[meetings.length - 1]!;
  const finding =
    `${all.toLocaleString("en-US")} accepted abstracts across ${meetings.length} meetings, ${label(first)} to ${label(last)}. ` +
    `The most at one meeting was ${total(biggest)}, in ${label(biggest)}. About ${posterShare}% were posters.`;
  return {
    meetings: meetings.length,
    finding,
    options: {
      data: rows,
      x: "meeting",
      y: "count",
      series: "format",
      xDomain: meetings.map(label),
      seriesDomain: [TALK, POSTER],
      wholeNumbers: true,
      title: "Accepted abstracts at each meeting",
      alt: finding,
      xLabel: null,
      yLabel: "Accepted abstracts",
      source: "This site's abstract archive. A meeting with no abstract record is left out.",
      summary: false,
      csv: true,
    },
  };
}
