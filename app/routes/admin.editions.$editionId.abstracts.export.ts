import { htmlToText } from "@drdustinedwards/site-helpers/text";
import type { Route } from "./+types/admin.editions.$editionId.abstracts.export";
import { requireChairEdition } from "~/lib/auth.server";
import { csvResponse } from "~/lib/csv.server";
import { ABSTRACT_LEVEL_LABELS, ABSTRACT_STATUS_LABELS } from "~/lib/vocab";

const label = <T extends string>(labels: Record<T, string>, value: string | null) =>
  value ? (labels[value as T] ?? value) : "";

/** The meeting's abstracts as a CSV file, one row per abstract. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const rows = await da.chairTools.listForExport(actor, edition.id);
  return csvResponse("abstracts.csv", [
    [
      "Code",
      "Title",
      "Status",
      "Level",
      "Topic",
      "Requested format",
      "Decided format",
      "Presenting author",
      "Authors",
      "Affiliations",
      "Submitter email",
      "Decision",
    ],
    ...rows.map((row) => [
      row.code,
      htmlToText(row.title),
      label(ABSTRACT_STATUS_LABELS, row.status),
      label(ABSTRACT_LEVEL_LABELS, row.level),
      row.topic,
      row.requestedFormat,
      row.decidedFormat,
      row.presenting.join("; "),
      row.authors.join("; "),
      row.affiliations.join("; "),
      row.submitterEmail,
      row.outcome,
    ]),
  ]);
}
