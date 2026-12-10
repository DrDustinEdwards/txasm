import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Banner } from "capsomer/react/banner";
import { Panel } from "capsomer/react/panel";
import { Stack } from "capsomer/react/stack";
import { Empty } from "capsomer/react/empty";
import { AdminList, type ListColumn } from "~/components/list-view";
import { EditToggle, useOpenRows } from "~/components/row-edit";
import { PLAIN_SPEC, plainView, queryList, type ListSpec } from "~/lib/list-query";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import { ButtonLink, Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { Text, Title } from "capsomer/react/text";
import { RichText } from "capsomer/react/trusted-html";
import { TextField } from "capsomer/react/field";
import { NativeSelect } from "capsomer/react/select-native";
import { useActionData } from "react-router";
import { AdminAction } from "~/components/admin-action";
import { ConfirmForm, RowAction } from "~/components/confirm-form";
import { IntentForm } from "~/components/intent-form";
import { joinMeta } from "~/lib/format";
import { ReminderPanel } from "~/components/reminder-panel";
import { remindOpenWork } from "~/lib/outreach.server";
import { env } from "cloudflare:workers";
import { AdminPage } from "~/components/admin-page";
import type { Route } from "./+types/admin.editions.$editionId.judging";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { requireChairEdition } from "~/lib/auth.server";
import { chairJudgingForm } from "~/lib/judging-form.server";
import { ConflictOfInterestError, getDataAccess } from "~/lib/data-access";
import { MIN_JUDGES } from "~/lib/data-access/judging-model";
import { formError } from "~/lib/form.server";
import { competitionGroupTitle } from "~/lib/competition-group";
import { DEFAULT_JUDGES_PER_ENTRY } from "~/lib/vocab";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Judging"));
}

type Board = Awaited<ReturnType<ReturnType<typeof getDataAccess>["judging"]["board"]>>;
type Entry = Board["entries"][number];
type Judge = Board["judges"][number] & { id: string };

const groupKey = (entry: Pick<Entry, "level" | "format">) => `${entry.level}:${entry.format}`;

/** The presentations table's address: ?q=&show=&group=&sort=&dir=&page=. The groups are the ones that have an entry. */
function specFor(groups: readonly { value: string; label: string }[]): ListSpec<Entry> {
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
            test: (row) => row.judges.length < MIN_JUDGES,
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

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const [board, criteria, owing, lastRun] = await Promise.all([
    da.judging.board(actor, edition.id),
    da.judging.criteria(actor, edition.id),
    da.reminders.openWork(actor, edition.id, "judge"),
    da.emailLog.lastRun(actor, edition.id, "judge_reminder"),
  ]);
  const groups = [
    ...new Map(
      board.entries.map((entry) => [
        groupKey(entry),
        { value: groupKey(entry), label: competitionGroupTitle(entry.level, entry.format) },
      ]),
    ).values(),
  ];
  const { matching: _matching, ...list } = queryList(
    board.entries,
    new URL(request.url),
    specFor(groups),
  );
  return {
    edition,
    closed: Boolean(board.closedAt),
    judges: board.judges.map((judge) => ({ ...judge, id: judge.userId })),
    list,
    groups,
    hasRubric: criteria.length > 0,
    owing: owing.map((p) => ({
      userId: p.userId,
      name: p.name,
      email: p.email,
      open: p.open.length,
    })),
    lastRun,
    short: board.entries.filter((entry) => entry.judges.length < MIN_JUDGES).length,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { actor, judging, field } = await chairJudgingForm(request, params.editionId);
  const editionId = params.editionId;
  try {
    switch (field("intent")) {
      case "remind": {
        const da = getDataAccess(env);
        const edition = await da.editions.getById(actor, editionId);
        const sent = await remindOpenWork(env, da, actor, edition, "judge", field("note"));
        return { ok: sent.summary };
      }
      case "assign":
        if (!field("judgeId")) return { error: "Choose a judge." };
        await judging.assign(actor, {
          editionId,
          abstractId: field("abstractId"),
          judgeId: field("judgeId"),
        });
        return { ok: "Judge assigned." };
      case "unassign":
        await judging.unassign(actor, field("assignmentId"));
        return { ok: "Judge removed." };
      case "auto": {
        const result = await judging.autoAssign(actor, editionId, Number(field("perEntry")));
        const short = result.short
          ? ` ${result.short} still short: there are not enough judges without a conflict.`
          : "";
        return { ok: `${result.assigned} assignments made.${short}` };
      }
      case "institution":
        await judging.setJudgeInstitution(actor, {
          editionId,
          userId: field("userId"),
          institution: field("institution"),
        });
        return { ok: "Saved." };
      case "close":
      case "open":
        await judging.setClosed(actor, editionId, field("intent") === "close");
        return { ok: field("intent") === "close" ? "Judging is closed." : "Judging is open." };
      default:
        return { error: "Unknown action." };
    }
  } catch (error) {
    if (error instanceof ConflictOfInterestError) return { error: error.message };
    return formError(error);
  }
}

export default function EditionJudging({ loaderData }: Route.ComponentProps) {
  const { edition, closed, judges, list, groups, hasRubric, owing, lastRun, short } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const base = `/admin/editions/${edition.id}`;
  const { open, toggle } = useOpenRows();

  const scored = judges.reduce((sum, judge) => sum + judge.scored, 0);
  const assigned = judges.reduce((sum, judge) => sum + judge.assigned, 0);

  const judgeColumns: ListColumn<Judge>[] = [
    {
      key: "name",
      header: "Judge",
      cell: (judge) => (
        <>
          {judge.name || judge.email}
          {judge.name ? <span className="sub">{judge.email}</span> : null}
        </>
      ),
    },
    {
      key: "institution",
      header: "Institution",
      drop: 1,
      cell: (judge) => judge.institution || "Not set",
    },
    {
      key: "scored",
      header: "Scoring",
      phone: "status",
      cell: (judge) => (
        <Pill
          tone={judge.assigned === 0 ? "muted" : judge.scored === judge.assigned ? "ok" : "info"}
        >
          {judge.assigned === 0
            ? "Nothing Assigned"
            : `${judge.scored} of ${judge.assigned} Scored`}
        </Pill>
      ),
    },
  ];

  const entryColumns: ListColumn<Entry>[] = [
    {
      key: "title",
      header: "Presentation",
      sortable: true,
      cell: (entry) => (
        <>
          <span className="clamp-2">
            {entry.code ? `${entry.code} ` : ""}
            <RichText as="span" html={entry.title} fallback="Untitled" />
          </span>
          <span className="sub">{joinMeta([entry.presenter, ...entry.institutions])}</span>
        </>
      ),
    },
    {
      key: "group",
      header: "Group",
      sortable: true,
      drop: 1,
      cell: (entry) => competitionGroupTitle(entry.level, entry.format),
    },
    {
      key: "judges",
      header: "Judges",
      sortable: true,
      drop: 2,
      phone: "key",
      cell: (entry) =>
        entry.judges.length === 0
          ? "None"
          : entry.judges
              .map((judge) => `${judge.name}${judge.scored ? " (scored)" : ""}`)
              .join(", "),
    },
    {
      key: "status",
      header: "Status",
      phone: "status",
      cell: (entry) =>
        entry.judges.length < MIN_JUDGES ? <Pill tone="warn">Fewer Than {MIN_JUDGES}</Pill> : null,
    },
  ];

  return (
    <AdminPage
      title="Judging"
      edition={edition}
      actions={
        <>
          <ButtonLink to={`${base}/judging/rubric`}>Rubric</ButtonLink>
          <ButtonLink to={`${base}/judging/results`}>Results</ButtonLink>
        </>
      }
    >
      <FormStatus status={status} />
      {hasRubric ? null : (
        <Banner tone="info">
          Judges cannot score until the rubric is set.{" "}
          <Link to={`${base}/judging/rubric`}>Set Up the Rubric</Link>
        </Banner>
      )}

      <div className="cap-cluster">
        {closed ? (
          <Pill tone="muted">Judging Is Closed</Pill>
        ) : (
          <Pill tone="ok">Judging Is Open</Pill>
        )}
        <Text as="span" size="small" tone="muted">
          {closed ? "Scores can no longer change. " : ""}
          {scored} of {assigned} score sheets in
          {short > 0 ? `. ${short} with fewer than ${MIN_JUDGES} judges` : ""}
        </Text>
        {closed ? (
          <RowAction intent="open" fields={{}} variant="default">
            Open Judging Again
          </RowAction>
        ) : (
          <ConfirmForm
            intent="close"
            fields={{}}
            variant="default"
            confirm={{
              title: "Close Judging?",
              lead: "Judges can no longer change their scores until you open it again.",
              action: "Close Judging",
            }}
          >
            Close Judging
          </ConfirmForm>
        )}
      </div>

      <Panel title="Assign Automatically">
        <IntentForm intent="auto" submit="Assign Automatically" size="sm" disabled={closed} inline>
          <TextField
            id="perEntry"
            name="perEntry"
            label="Judges for Each Presentation"
            type="number"
            inputMode="numeric"
            min={1}
            max={10}
            defaultValue={DEFAULT_JUDGES_PER_ENTRY}
            size={4}
          />
        </IntentForm>
      </Panel>

      <Stack as="section" gap={3} aria-labelledby="entries-heading">
        <Title as="h2" size={4} id="entries-heading">
          Presentations
        </Title>
        <AdminList
          base={`${base}/judging`}
          spec={specFor(groups)}
          view={list}
          columns={entryColumns}
          caption="Presentations in the competition"
          noun="presentations"
          searchLabel="Search by Code, Title or Presenter"
          rowName={(entry) => entry.code ?? entry.presenter}
          rowAction={(entry) => (
            <EditToggle
              open={open.has(entry.id)}
              onToggle={() => toggle(entry.id)}
              label="Judges"
              subject={`for ${entry.code ?? entry.presenter}`}
            />
          )}
          rowDetail={(entry) =>
            open.has(entry.id) ? (
              <Stack gap={3}>
                {entry.judges.length > 0 ? (
                  <ul className="cap-cluster" aria-label="Judges assigned">
                    {entry.judges.map((judge) => (
                      <li key={judge.assignmentId} className="cap-cluster" data-gap="1">
                        <Pill tone={judge.scored ? "ok" : "muted"}>
                          {judge.name}
                          {judge.scored ? ", Scored" : ""}
                        </Pill>
                        <ConfirmForm
                          intent="unassign"
                          fields={{ assignmentId: judge.assignmentId }}
                          label={`Remove ${judge.name}`}
                          confirm={{
                            title: `Remove ${judge.name} from this presentation?`,
                            ...(judge.scored
                              ? { lead: "The scores this judge gave it are deleted." }
                              : {}),
                            action: "Remove Judge",
                          }}
                        >
                          Remove
                        </ConfirmForm>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {entry.steppedAside.map((judge) => (
                  <Text size="small" tone="muted" key={judge.name}>
                    {judge.name} declared a conflict{judge.note ? `: ${judge.note}` : ""}
                  </Text>
                ))}
                {entry.free.length === 0 ? (
                  <Text as="span" size="small" tone="muted">
                    No other judge is free of a conflict.
                  </Text>
                ) : (
                  <IntentForm
                    intent="assign"
                    fields={{ abstractId: entry.id }}
                    submit="Add Judge"
                    size="sm"
                    disabled={closed}
                    inline
                  >
                    <NativeSelect
                      name="judgeId"
                      defaultValue=""
                      aria-label={`Judge for ${entry.code ?? entry.presenter}`}
                      size="sm"
                      options={[
                        { value: "", label: "Choose a Judge", disabled: true },
                        ...entry.free.map((judge) => ({
                          value: judge.userId,
                          label: judge.name,
                        })),
                      ]}
                    />
                  </IntentForm>
                )}
              </Stack>
            ) : null
          }
          empty={<Empty kind="nothing-yet" title="No presentations in the competition yet." />}
        />
      </Stack>

      <Stack as="section" gap={3} aria-labelledby="judges-heading">
        <Title as="h2" size={4} id="judges-heading">
          Judges
        </Title>
        <AdminList
          base={`${base}/judging`}
          spec={PLAIN_SPEC}
          view={plainView(judges)}
          columns={judgeColumns}
          caption="Judges"
          noun="judges"
          searchLabel="Search Judges"
          rowName={(judge) => judge.name || judge.email}
          rowAction={(judge) => (
            <EditToggle
              open={open.has(judge.id)}
              onToggle={() => toggle(judge.id)}
              label="Institution"
              subject={`of ${judge.name || judge.email}`}
            />
          )}
          rowDetail={(judge) =>
            open.has(judge.id) ? (
              <IntentForm
                intent="institution"
                fields={{ userId: judge.userId }}
                submit="Save Institution"
                size="sm"
                inline
              >
                <TextField
                  id={`inst-${judge.userId}`}
                  name="institution"
                  label={`Institution of ${judge.name || judge.email}`}
                  labelHidden
                  defaultValue={judge.institution}
                  placeholder={judge.knownInstitutions[0] ?? "Institution, to avoid conflicts"}
                />
              </IntentForm>
            ) : null
          }
          empty={
            <Empty
              kind="nothing-yet"
              title="No judges yet."
              action={
                <AdminAction to={`${base}/roles`} button>
                  Add Judges
                </AdminAction>
              }
            />
          }
        />
      </Stack>

      {assigned > 0 ? <ReminderPanel noun="judges" people={owing} lastRun={lastRun} /> : null}
    </AdminPage>
  );
}
