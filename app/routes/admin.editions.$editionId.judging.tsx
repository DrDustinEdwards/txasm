import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Banner } from "capsomer/react/banner";
import { Panel } from "capsomer/react/panel";
import { Stack } from "capsomer/react/stack";
import { Empty } from "capsomer/react/empty";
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
import { competitionGroupLabel, DEFAULT_JUDGES_PER_ENTRY } from "~/lib/vocab";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Judging"));
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const { actor, da, edition } = await requireChairEdition(request, params.editionId);
  const [board, criteria, owing, lastRun] = await Promise.all([
    da.judging.board(actor, edition.id),
    da.judging.criteria(actor, edition.id),
    da.reminders.openWork(actor, edition.id, "judge"),
    da.emailLog.lastRun(actor, edition.id, "judge_reminder"),
  ]);
  return {
    edition,
    board,
    hasRubric: criteria.length > 0,
    owing: owing.map((p) => ({
      userId: p.userId,
      name: p.name,
      email: p.email,
      open: p.open.length,
    })),
    lastRun,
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
  const { edition, board, hasRubric, owing, lastRun } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const base = `/admin/editions/${edition.id}`;
  const closed = !!board.closedAt;

  const scored = board.judges.reduce((sum, judge) => sum + judge.scored, 0);
  const assigned = board.judges.reduce((sum, judge) => sum + judge.assigned, 0);
  const short = board.entries.filter((entry) => entry.judges.length < MIN_JUDGES).length;

  return (
    <AdminPage
      title="Judging"
      edition={edition}
      actions={
        <>
          <ButtonLink to={`/admin/editions/${edition.id}/judging/rubric`} size="sm">
            Rubric
          </ButtonLink>
          <ButtonLink to={`/admin/editions/${edition.id}/judging/results`} size="sm">
            Results
          </ButtonLink>
        </>
      }
    >
      <FormStatus status={status} />
      {assigned > 0 ? <ReminderPanel noun="judges" people={owing} lastRun={lastRun} /> : null}
      {hasRubric ? null : (
        <Banner tone="info">
          Judges cannot score until the rubric is set.{" "}
          <Link to={`${base}/judging/rubric`}>Set up the rubric</Link>
        </Banner>
      )}

      <Text size="small" tone="muted">
        {scored} of {assigned} score sheets in
        {short > 0 ? `. ${short} with fewer than ${MIN_JUDGES} judges` : ""}
      </Text>

      <div className="cap-cluster">
        {closed ? (
          <Pill tone="muted">Judging is closed: scores can no longer change</Pill>
        ) : (
          <Pill tone="ok">Judging is open</Pill>
        )}
        {closed ? (
          <RowAction intent="open" fields={{}} variant="default">
            Open judging again
          </RowAction>
        ) : (
          <ConfirmForm
            intent="close"
            fields={{}}
            variant="default"
            confirm={{
              title: "Close judging?",
              lead: "Judges can no longer change their scores until you open it again.",
              action: "Close judging",
            }}
          >
            Close judging
          </ConfirmForm>
        )}
      </div>

      <Panel title="Assign Automatically">
        <IntentForm intent="auto" submit="Assign automatically" disabled={closed} inline>
          <TextField
            id="perEntry"
            name="perEntry"
            label="Judges for each presentation"
            type="number"
            inputMode="numeric"
            min={1}
            max={10}
            defaultValue={DEFAULT_JUDGES_PER_ENTRY}
            size={4}
          />
        </IntentForm>
      </Panel>

      <Stack as="section" gap={3}>
        <Title as="h2" size={4}>
          Judges
        </Title>
        {board.judges.length === 0 ? (
          <Empty
            kind="nothing-yet"
            title="No judges yet."
            action={
              <AdminAction to={`${base}/roles`} button>
                Add judges
              </AdminAction>
            }
          />
        ) : (
          <ul className="divided" aria-label="Judges">
            {board.judges.map((judge) => (
              <li key={judge.userId} className="row-pad">
                <Stack gap={2}>
                  <div className="cap-spread">
                    <Stack gap={1}>
                      <strong>{judge.name || judge.email}</strong>
                      {judge.name ? (
                        <Text as="span" size="small" tone="muted">
                          {judge.email}
                        </Text>
                      ) : null}
                    </Stack>
                    <Pill
                      tone={
                        judge.assigned === 0
                          ? "muted"
                          : judge.scored === judge.assigned
                            ? "ok"
                            : "info"
                      }
                    >
                      {judge.assigned === 0
                        ? "Nothing assigned"
                        : `${judge.scored} of ${judge.assigned} scored`}
                    </Pill>
                  </div>
                  <IntentForm
                    intent="institution"
                    fields={{ userId: judge.userId }}
                    submit="Save institution"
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
                </Stack>
              </li>
            ))}
          </ul>
        )}
      </Stack>

      <Stack as="section" gap={3}>
        <Title as="h2" size={4}>
          Presentations
        </Title>
        {board.entries.length === 0 ? (
          <Empty kind="nothing-yet" title="No presentations in the competition yet." />
        ) : (
          <ul className="divided" aria-label="Presentations in the competition">
            {board.entries.map((entry) => (
              <li key={entry.id} className="row-pad">
                <Stack gap={2}>
                  <div className="cap-spread">
                    <Stack gap={1}>
                      <span>
                        {entry.code ? <strong>{entry.code} </strong> : null}
                        <RichText as="span" html={entry.title} fallback="Untitled" />
                      </span>
                      <Text as="span" size="small" tone="muted">
                        {joinMeta([entry.presenter, ...entry.institutions])}
                      </Text>
                    </Stack>
                    <span className="cap-cluster" data-justify="end">
                      <Pill variant="secondary">
                        {competitionGroupLabel(entry.level, entry.format)}
                      </Pill>
                      {entry.judges.length < MIN_JUDGES ? (
                        <Pill tone="warn">Fewer than {MIN_JUDGES} judges</Pill>
                      ) : null}
                    </span>
                  </div>
                  {entry.judges.length > 0 ? (
                    <ul className="cap-cluster" aria-label="Judges assigned">
                      {entry.judges.map((judge) => (
                        <li key={judge.assignmentId} className="cap-cluster" data-gap="1">
                          <Pill tone={judge.scored ? "ok" : "muted"}>
                            {judge.name}
                            {judge.scored ? ", scored" : ""}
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
                              action: "Remove judge",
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
                      submit="Add judge"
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
                          { value: "", label: "Choose a judge", disabled: true },
                          ...entry.free.map((judge) => ({
                            value: judge.userId,
                            label: judge.name,
                          })),
                        ]}
                      />
                    </IntentForm>
                  )}
                </Stack>
              </li>
            ))}
          </ul>
        )}
      </Stack>
    </AdminPage>
  );
}
