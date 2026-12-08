import { Banner } from "capsomer/react/banner";
import { Stack } from "capsomer/react/stack";
import { Disclosure } from "capsomer/react/disclosure";
import { Empty } from "capsomer/react/empty";
import { ButtonLink } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { Text } from "capsomer/react/text";
import { RichText } from "capsomer/react/trusted-html";
import { EditionPageHead } from "~/components/edition-page-head";
import type { Route } from "./+types/admin.editions.$editionId.judging.results";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireChairEdition } from "~/lib/auth.server";
import { MIN_JUDGES } from "~/lib/data-access/judging-model";
import { competitionGroupLabel } from "~/lib/vocab";
import "capsomer/disclosure.css";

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
        <Text size="small" tone="muted">
          Only chairs see this page. Each group is ranked by the average of its judges&apos; totals,
          out of {results.maxTotal}.
        </Text>
      </EditionPageHead>
      {results.closedAt ? null : (
        <Banner tone="info">Judging is still open, so these results can change.</Banner>
      )}

      {results.groups.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No presentations are in the competition yet."
          action={<ButtonLink to={base}>Go to judging</ButtonLink>}
        />
      ) : null}

      {results.groups.map((group) => (
        <Stack as="section" gap={2} key={`${group.level}-${group.format}`}>
          <h2 className="subsection-title">{competitionGroupLabel(group.level, group.format)}</h2>
          {group.entries.length === 0 ? (
            <Text size="small" tone="muted">
              No presentations in this group.
            </Text>
          ) : (
            <ol className="divided">
              {group.entries.map((entry) => (
                <li key={entry.id} className="row-pad">
                  <Stack gap={2}>
                    <div className="cap-spread">
                      <Stack gap={1}>
                        <span>
                          <strong>{entry.rank === null ? "Not scored" : `${entry.rank}.`} </strong>
                          {entry.code ? <strong>{entry.code} </strong> : null}
                          <RichText as="span" html={entry.title} fallback="Untitled" />
                        </span>
                        <Text as="span" size="small" tone="muted">
                          {entry.presenter}
                        </Text>
                      </Stack>
                      <span className="cap-cluster" data-justify="end">
                        {entry.mean === null ? null : (
                          <strong className="tabular">{entry.mean.toFixed(2)}</strong>
                        )}
                        <Pill tone={entry.short ? "warn" : "ok"}>
                          {entry.judges.length} of {entry.assigned} scored
                          {entry.short ? `, fewer than ${MIN_JUDGES}` : ""}
                        </Pill>
                      </span>
                    </div>
                    {entry.judges.length > 0 ? (
                      <Disclosure summary="Each judge" size="sm" marker="triangle">
                        <ul className="divided">
                          {entry.judges.map((judge) => (
                            <li key={judge.name} className="cap-spread row-pad">
                              <Stack gap={1}>
                                <span>{judge.name}</span>
                                {judge.comment ? (
                                  <Text as="span" size="small" tone="muted">
                                    {judge.comment}
                                  </Text>
                                ) : null}
                              </Stack>
                              <span className="tabular">{judge.total}</span>
                            </li>
                          ))}
                        </ul>
                      </Disclosure>
                    ) : null}
                  </Stack>
                </li>
              ))}
            </ol>
          )}
        </Stack>
      ))}
    </Stack>
  );
}
