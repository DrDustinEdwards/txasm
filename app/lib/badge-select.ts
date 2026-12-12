// Who a print of name badges is for: the choice the badge tool offers, as one pure function the page (for its live count)
// and the PDF route (for the badges themselves) both use, so the count shown is the count printed.
import { fromDateTimeLocal } from "capsomer/behavior/field";
import { MEETING_ZONE } from "./format";

export const WHO = ["all", "unprinted", "people", "types", "since"] as const;
export type Who = (typeof WHO)[number];

export const WHO_LABELS: Record<Who, string> = {
  all: "Everyone",
  unprinted: "Only Those Not Yet Printed",
  people: "Chosen People",
  types: "Registration Types",
  since: "Registered Since",
};

/** One active registration as the tool lists it. Times are milliseconds. */
export interface BadgeRow {
  id: string;
  firstName: string;
  lastName: string;
  badgeName: string | null;
  institution: string | null;
  category: string;
  categoryId: string;
  registeredAt: number;
  printedAt: number | null;
}

export interface BadgeChoice {
  who: Who;
  ids: readonly string[];
  typeIds: readonly string[];
  /** A date typed as YYYY-MM-DD, the start of that day in the meeting's zone. */
  since: string;
}

export const displayName = (row: Pick<BadgeRow, "firstName" | "lastName" | "badgeName">) =>
  row.badgeName?.trim() || `${row.firstName} ${row.lastName}`.trim();

/** The start of `day` (YYYY-MM-DD) in the meeting's zone, in milliseconds; null when it is not a date. */
export function meetingDayStart(day: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const moment = fromDateTimeLocal(`${day}T00:00`, MEETING_ZONE);
  return moment && !Number.isNaN(moment.getTime()) ? moment.getTime() : null;
}

/** The rows the choice names, in the order given (the list's surname order). */
export function selectBadges(rows: readonly BadgeRow[], choice: BadgeChoice): BadgeRow[] {
  switch (choice.who) {
    case "all":
      return [...rows];
    case "unprinted":
      return rows.filter((row) => row.printedAt === null);
    case "people": {
      const wanted = new Set(choice.ids);
      return rows.filter((row) => wanted.has(row.id));
    }
    case "types": {
      const wanted = new Set(choice.typeIds);
      return rows.filter((row) => wanted.has(row.categoryId));
    }
    case "since": {
      const from = meetingDayStart(choice.since);
      return from === null ? [] : rows.filter((row) => row.registeredAt >= from);
    }
  }
}

/** The choice from posted or typed values, with anything unknown made safe. */
export function cleanChoice(input: {
  who: unknown;
  ids: readonly unknown[];
  typeIds: readonly unknown[];
  since: unknown;
}): BadgeChoice {
  const who = WHO.find((known) => known === input.who) ?? "all";
  const text = (list: readonly unknown[]) => list.map(String).slice(0, 5000);
  return {
    who,
    ids: text(input.ids),
    typeIds: text(input.typeIds),
    since: String(input.since ?? ""),
  };
}
