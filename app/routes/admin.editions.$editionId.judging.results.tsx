import { Banner } from "capsomer/react/banner";
import { Stack } from "capsomer/react/stack";
import { Table } from "capsomer/react/table";
import { Text } from "capsomer/react/text";
import { RichText } from "capsomer/react/trusted-html";
import { EditionPageHead } from "~/components/edition-page-head";
import type { Route } from "./+types/admin.editions.$editionId.judging.results";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireChairEdition } from "~/lib/auth.server";
import { MIN_JUDGES } from "~/lib/data-access/judging-model";
import { competitionGroupLabel } from "~/lib/vocab";
import "capsomer/table.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Judging results"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  return { edition, results: await da.judgeScores.results(actor, edition.id) };
}

export default function EditionJudgingResults({ loaderData }: Route.ComponentProps) {
  const { edition, results } = loaderData;
  const base = `/admin/editions/${edition.id}/judging`;

  return (
    <Stack gap={6}>
      <EditionPageHead
        title="Judging results"
        edition={edition}
        links={[
          { to: base, label: "Judging" },
          { to: `${base}/results/export`, label: "Download spreadsheet" },
        ]}
      >
        <p className="cap-muted">
          Only chairs see this page. Each group is ranked by the average of its judges&apos; totals,
          out of {results.maxTotal}.
        </p>
      </EditionPageHead>
      {results.closedAt ? null : (
        <Banner tone="info">Judging is still open, so these results can change.</Banner>
      )}

      {results.groups.map((group) => (
        <Stack as="section" gap={3} key={`${group.level}-${group.format}`}>
          <h2 className="subsection-title">{competitionGroupLabel(group.level, group.format)}</h2>
          {group.entries.length === 0 ? (
            <p>No presentations in this group.</p>
          ) : (
            <Table caption={competitionGroupLabel(group.level, group.format)} captionHidden>
              <thead>
                <tr>
                  <th scope="col">Place</th>
                  <th scope="col">Presentation</th>
                  <th scope="col">Average</th>
                  <th scope="col">Judges</th>
                  <th scope="col">Each judge</th>
                </tr>
              </thead>
              <tbody>
                {group.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.rank ?? "Not scored"}</td>
                    <td>
                      {entry.code ? <strong>{entry.code} </strong> : null}
                      <RichText as="span" html={entry.title} fallback="Untitled" />
                      <Text as="span" size="small" tone="muted">
                        <br />
                        {entry.presenter}
                      </Text>
                    </td>
                    <td>{entry.mean === null ? "" : entry.mean.toFixed(2)}</td>
                    <td>
                      {entry.judges.length} of {entry.assigned}
                      {entry.short ? (
                        <Text as="span" size="small" tone="crit">
                          <br />
                          Fewer than {MIN_JUDGES} scores
                        </Text>
                      ) : null}
                    </td>
                    <td>
                      {entry.judges.map((judge) => (
                        <p key={judge.name}>
                          {judge.name}: {judge.total}
                          {judge.comment ? (
                            <Text as="span" size="small" tone="muted">
                              <br />
                              {judge.comment}
                            </Text>
                          ) : null}
                        </p>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Stack>
      ))}
    </Stack>
  );
}
