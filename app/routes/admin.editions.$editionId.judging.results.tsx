import { Banner } from "capsomer/react/banner";
import { Field, TextField } from "capsomer/react/field";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { NativeSelect } from "capsomer/react/select-native";
import { data, useActionData } from "react-router";
import { Stack } from "capsomer/react/stack";
import { Empty } from "capsomer/react/empty";
import { ButtonLink, Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { Text, Title } from "capsomer/react/text";
import { RichText } from "capsomer/react/trusted-html";
import { AdminPage } from "~/components/admin-page";
import { JudgingTabs } from "~/components/judging-lists";
import type { Route } from "./+types/admin.editions.$editionId.judging.results";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireChairEdition, requireChairForm } from "~/lib/auth.server";
import { formError } from "~/lib/form.server";
import { IntentForm } from "~/components/intent-form";
import { awardFits } from "~/lib/award-competition";
import { PLACEMENT_MAX } from "~/lib/data-access/award-records";
import { hiddenOwnNote, MIN_JUDGES } from "~/lib/data-access/judging-model";
import { competitionGroupTitle } from "~/lib/competition-group";
import { AdminList, type AdminListColumn } from "~/components/admin-list";
import { PageMenu } from "~/components/page-menu";
import { EditToggle, useOpenRows } from "~/components/row-edit";
import { PLAIN_SPEC, plainView } from "capsomer/behavior/admin-list";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Judging Results"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const results = await da.judgeScores.results(actor, edition.id);
  const { awards, recorded } = await da.awardRecords.forResults(
    actor,
    edition.id,
    results.groups.flatMap((group) => group.entries.map((entry) => entry.id)),
  );
  return { edition, results, awards, recorded };
}

// A result recorded as an award: the chair picks the award and the placement; the recipient is copied from the abstract.
export async function action({ request, params }: Route.ActionArgs) {
  const { actor, da, form, intent } = await requireChairForm(request, params.editionId);
  if (intent !== "record-award") return data({ error: "Unknown action." }, { status: 400 });
  try {
    await da.awardRecords.recordFromJudging(actor, {
      editionId: params.editionId,
      abstractId: String(form.get("abstractId") ?? ""),
      awardId: String(form.get("awardId") ?? ""),
      placement: String(form.get("placement") ?? ""),
    });
    return { ok: "Award recorded." };
  } catch (error) {
    return formError(error);
  }
}

const ORDINAL = new Intl.PluralRules("en-US", { type: "ordinal" });
const SUFFIX: Record<string, string> = { one: "st", two: "nd", few: "rd", other: "th" };
/** A rank as a placement reads on an award: 1st, 2nd, 3rd, 4th. */
const placementOf = (rank: number) => `${rank}${SUFFIX[ORDINAL.select(rank)] ?? "th"}`;

type Group = Route.ComponentProps["loaderData"]["results"]["groups"][number];
type Entry = Group["entries"][number];

export default function EditionJudgingResults({ loaderData }: Route.ComponentProps) {
  const { edition, results, awards, recorded } = loaderData;
  const base = `/admin/editions/${edition.id}/judging`;
  const status = useActionStatus(useActionData<typeof action>());
  const { open, toggle } = useOpenRows();
  // An award is recorded once judging is closed, for a scored entry, under an award for its level and format.
  const recordable = (group: Group, entry: Entry) =>
    results.closedAt && entry.rank !== null
      ? awards.filter((award) => awardFits(award, group))
      : [];
  const conflicts = results.groups.some((group) =>
    group.entries.some((entry) => entry.judges.some((judge) => judge.conflict)),
  );

  // Each group is a short ranked table, so it has no search or paging.
  const columns: AdminListColumn<Entry>[] = [
    {
      key: "title",
      header: "Presentation",
      cell: (entry) => (
        <>
          <span className="clamp-2">
            {entry.rank === null ? "Not Scored: " : `${entry.rank}. `}
            {entry.code ? `${entry.code} ` : ""}
            <RichText as="span" html={entry.title} fallback="Untitled" />
          </span>
          <span className="sub">{entry.presenter}</span>
        </>
      ),
    },
    {
      key: "mean",
      header: "Average",
      num: true,
      phone: "status",
      cell: (entry) => (entry.mean === null ? "–" : entry.mean.toFixed(2)),
    },
    {
      key: "scored",
      header: "Scores In",
      phone: "key",
      cell: (entry) => (
        <>
          {entry.judges.length} of {entry.assigned}{" "}
          {entry.short ? <Pill tone="warn">Fewer Than {MIN_JUDGES}</Pill> : null}{" "}
          {entry.judges.some((judge) => judge.conflict) ? (
            <Pill tone="warn">Judge Conflict</Pill>
          ) : null}
        </>
      ),
    },
    {
      key: "recorded",
      header: "Award",
      drop: 1,
      cell: (entry) =>
        recorded[entry.id] ? (
          <span className="cap-cluster">
            {recorded[entry.id].map((award) => (
              <Link key={`${award.awardSlug}-${award.placement}`} to={`/awards/${award.awardSlug}`}>
                {[award.awardName, award.placement].filter(Boolean).join(", ")}
              </Link>
            ))}
          </span>
        ) : (
          "–"
        ),
    },
  ];

  return (
    <AdminPage
      title="Judging"
      current="Results"
      edition={edition}
      parent={{ label: "Judging", href: base }}
      actions={
        <PageMenu
          items={[
            {
              label: "Download Spreadsheet",
              href: `/admin/editions/${edition.id}/judging/results/export`,
            },
          ]}
        />
      }
    >
      <JudgingTabs editionId={edition.id} tab="results" />
      <FormStatus status={status} />

      {results.closedAt ? null : (
        <Banner tone="info">
          Judging is still open, so these results can change. Close judging to record awards.
        </Banner>
      )}
      {results.closedAt && awards.length === 0 ? (
        <Banner tone="info">No award is on file, so no result can be recorded as one.</Banner>
      ) : null}
      {results.hiddenOwn > 0 ? (
        <Banner tone="info">{hiddenOwnNote(results.hiddenOwn)}</Banner>
      ) : null}
      {conflicts ? (
        <Banner tone="warn">
          A judge with a conflict scored a presentation. To leave those scores out, remove the judge
          on the <Link to={`${base}?show=conflict`}>Judging</Link> page.
        </Banner>
      ) : null}

      {results.groups.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No presentations are in the competition yet."
          action={<ButtonLink to={base}>Go to Judging</ButtonLink>}
        />
      ) : null}

      {results.groups.map((group) => (
        <Stack as="section" gap={2} key={`${group.level}-${group.format}-${group.topic}`}>
          <Title as="h2" size={4}>
            {competitionGroupTitle(group.level, group.format, group.topic)}
          </Title>
          {group.maxTotal > 0 ? (
            <Text size="small" tone="muted">
              Scores are out of {group.maxTotal}.
            </Text>
          ) : null}
          <AdminList
            base={`${base}/results`}
            spec={PLAIN_SPEC}
            view={plainView(group.entries)}
            columns={columns}
            caption={`${competitionGroupTitle(group.level, group.format, group.topic)} results`}
            noun="presentations"
            searchLabel="Search Presentations"
            rowName={(entry) => entry.code ?? entry.presenter}
            rowAction={(entry) => (
              <EditToggle
                open={open.has(entry.id)}
                onToggle={() => toggle(entry.id)}
                label="Details"
                subject={`for ${entry.code ?? entry.presenter}`}
              />
            )}
            rowDetail={(entry) =>
              open.has(entry.id) ? (
                <Stack gap={4}>
                  {entry.judges.length > 0 ? (
                    <ul className="divided" aria-label="Each judge">
                      {entry.judges.map((judge) => (
                        <li key={judge.name} className="cap-spread row-pad">
                          <Stack gap={1}>
                            <span>
                              {judge.name}{" "}
                              {judge.conflict ? (
                                <Pill tone="warn">Conflict: {judge.conflict}</Pill>
                              ) : null}
                            </span>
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
                  ) : (
                    <Text size="small" tone="muted">
                      No judge has scored this presentation.
                    </Text>
                  )}
                  {recordable(group, entry).length > 0 ? (
                    <IntentForm
                      intent="record-award"
                      fields={{ abstractId: entry.id }}
                      submit="Record as Award"
                      size="sm"
                    >
                      <div className="cap-grid" data-cols="2">
                        <Field label="Award" id={`award-${entry.id}`}>
                          <NativeSelect
                            id={`award-${entry.id}`}
                            name="awardId"
                            required
                            defaultValue={group.awardId ?? ""}
                            options={[
                              { value: "", label: "Choose an Award" },
                              ...recordable(group, entry).map((award) => ({
                                value: award.id,
                                label: award.name,
                              })),
                            ]}
                          />
                        </Field>
                        <TextField
                          id={`placement-${entry.id}`}
                          name="placement"
                          label="Placement"
                          maxLength={PLACEMENT_MAX}
                          defaultValue={entry.rank === null ? "" : placementOf(entry.rank)}
                        />
                      </div>
                    </IntentForm>
                  ) : null}
                </Stack>
              ) : null
            }
            empty={<Empty kind="nothing-yet" title="No presentations in this group." />}
          />
        </Stack>
      ))}
    </AdminPage>
  );
}
