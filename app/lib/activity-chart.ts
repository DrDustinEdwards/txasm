import type { LineChartOptions } from "enarratio/lite/line";
import { centralDay, MEETING_ZONE } from "./format";

// The overview's "how are we doing" charts: sign-ups or submissions added up day by day, with the meeting's closing
// dates marked, so a chair sees at a glance whether a meeting is on pace. Pure (days are Central calendar days), so
// the words and numbers are tested without a page.

const DAY = 86_400_000;
/** A closing date farther ahead than this is left off, so one far-off date does not squash the chart. */
const LOOKAHEAD_DAYS = 120;

type Row = { day: Date; total: number | null };

export interface ActivityInput {
  /** "Registrations" or "Abstracts": the series' name and what the finding counts. */
  what: string;
  /** When each one happened, in milliseconds. */
  times: readonly number[];
  /** When it opened, if the meeting says: the chart starts there, so the first days are not cropped. */
  opensAt: number | null;
  /** The dates to mark (a closing date). */
  marks: readonly { at: number; label: string }[];
  now: number;
}

export interface ActivityChart {
  options: Omit<LineChartOptions<Row>, "width" | "height">;
  finding: string;
}

/** A Central calendar day as a UTC midnight, so days step by 24 hours with no daylight saving in between. */
const dayStart = (ms: number) => Date.parse(`${centralDay(new Date(ms))}T00:00:00Z`);

const shortDay = (d: Date | number) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(d);

const count = (n: number, what: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? what.replace(/s$/, "") : what}`;

/** The chart, or null when nothing has happened yet (the page then says so instead of drawing an empty chart). */
export function activityChart(input: ActivityInput): ActivityChart | null {
  const times = [...input.times].filter((t) => t <= input.now).sort((a, b) => a - b);
  if (times.length === 0) return null;
  const today = dayStart(input.now);
  const first = Math.min(dayStart(times[0]!), input.opensAt ? dayStart(input.opensAt) : Infinity);
  const perDay = new Map<number, number>();
  for (const t of times) perDay.set(dayStart(t), (perDay.get(dayStart(t)) ?? 0) + 1);

  const marks = input.marks
    .map((m) => ({ at: dayStart(m.at), label: m.label }))
    .filter((m) => m.at >= first && m.at <= today + LOOKAHEAD_DAYS * DAY);
  const lastMark = Math.max(today, ...marks.map((m) => m.at));
  // A marked date is labelled to the right of its line, so the chart runs past the last one to leave the label room.
  const last =
    marks.length > 0
      ? lastMark + Math.max(3, Math.ceil((lastMark - first) / DAY / 4)) * DAY
      : lastMark;

  const data: Row[] = [];
  let total = 0;
  for (let day = first; day <= last; day += DAY) {
    if (day <= today) total += perDay.get(day) ?? 0;
    data.push({ day: new Date(day), total: day <= today ? total : null });
  }

  const week = times.filter((t) => t > input.now - 7 * DAY).length;
  const next = marks.filter((m) => m.at >= today).sort((a, b) => a.at - b.at)[0];
  const ahead = next ? Math.round((next.at - today) / DAY) : null;
  const finding =
    `${count(times.length, input.what.toLowerCase())} so far, ${week} in the last 7 days.` +
    (next && ahead !== null
      ? ` ${next.label} ${ahead === 0 ? "today" : ahead === 1 ? "tomorrow" : `in ${ahead} days`}, ${shortDay(next.at)}.`
      : "");

  return {
    finding,
    options: {
      data,
      x: "day",
      y: "total",
      xType: "time",
      zero: true,
      markers: marks.map((m) => ({ x: new Date(m.at), label: m.label })),
      formatX: (d) => shortDay(d),
      title: `${input.what} Over Time`,
      alt: finding,
      xLabel: null,
      yLabel: `${input.what}, added up`,
      source: `Counted from when each was made, by day in ${MEETING_ZONE.replace("_", " ")} time.`,
      summary: false,
      csv: true,
    },
  };
}

/** A meeting's closing dates worth marking on these charts, with the page's own words. */
export function closingMarks(edition: {
  registrationClosesAt: Date | null;
  submissionDeadline: Date | null;
}) {
  return {
    registrations: edition.registrationClosesAt
      ? [{ at: edition.registrationClosesAt.getTime(), label: "Registration closes" }]
      : [],
    abstracts: edition.submissionDeadline
      ? [{ at: edition.submissionDeadline.getTime(), label: "Abstracts due" }]
      : [],
  };
}
