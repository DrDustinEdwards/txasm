import type { BarChartOptions } from "enarratio/lite/bar";
import { plural } from "@drdustinedwards/site-helpers/text";

// Review progress for a meeting's chairs: reviews in against reviews assigned, overall and for each reviewer, so a chair
// sees who is behind and whether the work is spread evenly. Pure, so the numbers and words are tested without a page.

export const IN = "In";
export const WAITING = "Waiting";
/** A bar for each of at most this many reviewers: more would not fit a phone; the ones with the most waiting come first. */
export const MAX_REVIEWERS = 30;
/** Fewer reviewers than this and the overall meter says all there is to say. */
export const MIN_REVIEWERS = 2;

export interface AssignmentLine {
  reviewerId: string;
  reviewerName: string | null;
  reviewerEmail: string;
  reviewSubmitted: boolean;
}

export interface ReviewerProgress {
  reviewerId: string;
  name: string;
  assigned: number;
  submitted: number;
}

/** Each reviewer's assigned and sent reviews, the one with the most still waiting first, then by name. */
export function reviewerProgress(assignments: readonly AssignmentLine[]): ReviewerProgress[] {
  const by = new Map<string, ReviewerProgress>();
  for (const a of assignments) {
    const row = by.get(a.reviewerId) ?? {
      reviewerId: a.reviewerId,
      name: a.reviewerName?.trim() || a.reviewerEmail,
      assigned: 0,
      submitted: 0,
    };
    row.assigned += 1;
    if (a.reviewSubmitted) row.submitted += 1;
    by.set(a.reviewerId, row);
  }
  return [...by.values()].sort(
    (a, b) => b.assigned - b.submitted - (a.assigned - a.submitted) || a.name.localeCompare(b.name),
  );
}

export interface ReviewProgress {
  assigned: number;
  submitted: number;
  /** "12 of 40 reviews in." */
  summary: string;
  chart: {
    options: Omit<BarChartOptions<{ reviewer: string; state: string; count: number }>, "width">;
    finding: string;
  } | null;
}

export function reviewProgress(assignments: readonly AssignmentLine[]): ReviewProgress | null {
  if (assignments.length === 0) return null;
  const people = reviewerProgress(assignments);
  const submitted = assignments.filter((a) => a.reviewSubmitted).length;
  const summary = `${submitted} of ${plural(assignments.length, "review")} in.`;
  if (people.length < MIN_REVIEWERS)
    return { assigned: assignments.length, submitted, summary, chart: null };

  const shown = people.slice(0, MAX_REVIEWERS);
  const behind = people[0]!;
  const waiting = behind.assigned - behind.submitted;
  const finding =
    `${summary} ${plural(people.length, "reviewer")}. ` +
    (waiting > 0
      ? `${behind.name} has the most waiting, ${waiting} of ${behind.assigned}.`
      : "Every assigned review is in.") +
    (people.length > shown.length ? ` The ${shown.length} with the most waiting are shown.` : "");
  const data = shown.flatMap((p) => [
    { reviewer: p.name, state: IN, count: p.submitted },
    { reviewer: p.name, state: WAITING, count: p.assigned - p.submitted },
  ]);
  return {
    assigned: assignments.length,
    submitted,
    summary,
    chart: {
      finding,
      options: {
        data,
        x: "reviewer",
        y: "count",
        series: "state",
        orientation: "horizontal",
        layout: "stacked",
        xDomain: shown.map((p) => p.name),
        seriesDomain: [IN, WAITING],
        wholeNumbers: true,
        title: "Reviews by Reviewer",
        alt: finding,
        xLabel: null,
        yLabel: "Reviews assigned",
        source: "Each reviewer's assigned reviews, sent and still waiting.",
        height: Math.max(160, shown.length * 34 + 90),
        summary: false,
        csv: true,
      },
    },
  };
}
