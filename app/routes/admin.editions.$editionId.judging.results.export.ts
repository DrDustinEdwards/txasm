import type { Route } from "./+types/admin.editions.$editionId.judging.results.export";
import { requireChairEdition } from "~/lib/auth.server";
import { csvFile } from "~/lib/csv.server";
import { richTextPlain } from "capsomer/behavior/rich-text-field";
import { competitionGroupLabel } from "~/lib/vocab";
import { hiddenOwnNote, MIN_JUDGES } from "~/lib/data-access/judging-model";

/** The judging results as a CSV file, one row per presentation, in rank order within each group. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const { groups, hiddenOwn } = await da.judgeScores.results(actor, edition.id);
  return csvFile("judging-results.csv", [
    [
      "Group",
      "Place",
      "Code",
      "Title",
      "Presenter",
      "Average",
      "Out of",
      "Scores in",
      "Judges assigned",
      `Fewer than ${MIN_JUDGES} scores`,
      "Each judge",
      "Comments",
    ],
    ...groups.flatMap((group) =>
      group.entries.map((entry) => [
        [competitionGroupLabel(group.level, group.format), group.topic].filter(Boolean).join(": "),
        entry.rank,
        entry.code,
        richTextPlain(entry.title),
        entry.presenter,
        entry.mean?.toFixed(2),
        group.maxTotal || null,
        entry.judges.length,
        entry.assigned,
        entry.short ? "yes" : "no",
        entry.judges
          .map(
            (judge) =>
              `${judge.name}: ${judge.total}${judge.conflict ? ` (Conflict: ${judge.conflict})` : ""}`,
          )
          .join("; "),
        entry.judges
          .filter((judge) => judge.comment)
          .map((judge) => `${judge.name}: ${judge.comment}`)
          .join(" | "),
      ]),
    ),
    ...(hiddenOwn > 0 ? [[hiddenOwnNote(hiddenOwn)]] : []),
  ]);
}
