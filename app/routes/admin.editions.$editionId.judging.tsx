import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Banner } from "capsomer/react/banner";
import { queryList } from "capsomer/behavior/admin-list";
import { useOpenRows } from "~/components/row-edit";
import { JudgesList, PresentationsList } from "~/components/judging-lists";
import { JudgeCoverage } from "~/components/judge-coverage";
import { judgeCoverage } from "~/lib/judge-coverage";
import { groupKey, specFor } from "~/lib/judging-list";
import { Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { TextField } from "capsomer/react/field";
import { useActionData } from "react-router";
import { ConfirmForm, RowAction } from "~/components/confirm-form";
import { AdminForm } from "~/components/admin-form";
import { AddPanel, FormSection, PanelButton, useAddPanel } from "~/components/form-layout";
import { PageMenu } from "~/components/page-menu";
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
    // Both rubrics, or at least the one each decided presentation is scored with.
    hasRubric:
      criteria.length > 0 &&
      board.entries.every(
        (entry) => !entry.format || criteria.some((c) => c.rubric === entry.format),
      ),
    owing: owing.map((p) => ({
      userId: p.userId,
      name: p.name,
      email: p.email,
      open: p.open.length,
    })),
    lastRun,
    short: board.entries.filter((entry) => entry.seats < MIN_JUDGES).length,
    // Every entry against every judge: built from the whole board, not the table's current page or filter.
    coverage: judgeCoverage(
      board.entries.map((entry) => ({
        ...entry,
        judges: entry.judges.map((j) => ({ judgeId: j.judgeId, scored: j.scored })),
      })),
      board.judges,
    ),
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
  const { edition, closed, judges, list, groups, hasRubric, owing, lastRun, short, coverage } =
    loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const base = `/admin/editions/${edition.id}`;
  const rows = useOpenRows();
  const assign = useAddPanel(actionData, "auto");
  // A panel left open when judging closes goes away with it: the server refuses the run anyway.
  const assignOpen = assign.open && !closed;

  const scored = judges.reduce((sum, judge) => sum + judge.scored, 0);
  const assigned = judges.reduce((sum, judge) => sum + judge.assigned, 0);

  return (
    <AdminPage
      title="Judging"
      edition={edition}
      actions={
        <>
          <PanelButton panel={{ open: assignOpen, show: assign.show }} primary disabled={closed}>
            Assign Automatically
          </PanelButton>
          <PageMenu
            items={[
              { label: "Judging Rubric", href: `${base}/judging/rubric` },
              { label: "Judging Results", href: `${base}/judging/results` },
            ]}
          />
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

      <AddPanel open={assignOpen} title="Assign Automatically" id="assign-automatically">
        <AdminForm
          intent="auto"
          submit="Assign Automatically"
          busy="Assigning..."
          onCancel={assign.hide}
          post={actionData}
        >
          <FormSection
            help={`Brings each presentation up to this many judges, leaving out any judge with a conflict. Judges already assigned stay.`}
          >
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
          </FormSection>
        </AdminForm>
      </AddPanel>

      <PresentationsList
        base={`${base}/judging`}
        groups={groups}
        list={list}
        closed={closed}
        rows={rows}
      />

      <JudgesList base={`${base}/judging`} judges={judges} rows={rows} />

      {coverage && assigned > 0 ? (
        <Stack as="section" gap={3} aria-labelledby="coverage-heading">
          <Title as="h2" size={4} id="coverage-heading">
            Who Judges What
          </Title>
          <JudgeCoverage coverage={coverage} />
        </Stack>
      ) : null}

      {assigned > 0 ? <ReminderPanel noun="judges" people={owing} lastRun={lastRun} /> : null}
    </AdminPage>
  );
}
