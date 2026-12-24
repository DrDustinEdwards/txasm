import { htmlToText } from "@drdustinedwards/site-helpers/text";
import type { getDataAccess } from "~/lib/data-access";
import { MIN_JUDGES } from "~/lib/data-access/judging-model";
import { competitionGroupTitle } from "~/lib/competition-group";
import type { ListSpec } from "capsomer/behavior/admin-list";

type Board = Awaited<ReturnType<ReturnType<typeof getDataAccess>["judging"]["board"]>>;
export type Entry = Board["entries"][number];
export type Judge = Board["judges"][number] & { id: string };

export const groupKey = (entry: Pick<Entry, "level" | "format">) =>
  `${entry.level}:${entry.format}`;

/** The presentations table's address: ?q=&show=&group=&sort=&dir=&page=. The groups are the ones that have an entry. */
export function specFor(groups: readonly { value: string; label: string }[]): ListSpec<Entry> {
  return {
    search: (row) =>
      `${row.code ?? ""} ${htmlToText(row.title)} ${row.presenter} ${row.institutions.join(" ")}`,
    filters: [
      {
        key: "show",
        label: "Show",
        options: [
          { value: "all", label: "All Presentations", test: () => true },
          {
            value: "short",
            label: `Fewer Than ${MIN_JUDGES} Judges`,
            test: (row) => row.seats < MIN_JUDGES,
          },
          {
            value: "conflict",
            label: "Judge Conflicts",
            test: (row) => row.judges.some((judge) => judge.conflict),
          },
          {
            value: "unscored",
            label: "Scores Still Due",
            test: (row) => row.judges.some((judge) => !judge.scored),
          },
        ],
      },
      {
        key: "group",
        label: "Group",
        options: [
          { value: "all", label: "All Groups", test: () => true },
          ...groups.map((group) => ({
            value: group.value,
            label: group.label,
            test: (row: Entry) => groupKey(row) === group.value,
          })),
        ],
      },
    ],
    sorts: {
      code: (row) => row.code,
      title: (row) => htmlToText(row.title),
      presenter: (row) => row.presenter,
      group: (row) => competitionGroupTitle(row.level, row.format),
      judges: (row) => row.judges.length,
    },
    sort: { key: "code", dir: "asc" },
    perPage: 30,
  };
}
