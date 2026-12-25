import { Form, useActionData } from "react-router";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { ButtonLink, routerRenderLink } from "capsomer/react/link";
import { NativeSelect } from "capsomer/react/select-native";
import { StatTile, StatTiles } from "capsomer/react/stat-tile";
import { plural } from "@drdustinedwards/site-helpers/text";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import "capsomer/stat-tile.css";
import "~/styles/admin-home.css";
import type { Route } from "./+types/admin.editions.$editionId";
import { AdminPage } from "~/components/admin-page";
import { DateTimeline } from "capsomer/react/date-timeline";
import "capsomer/date-timeline.css";
import { EditionStatusPill } from "~/components/edition-status-pill";
import { useSending } from "~/components/intent-form";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { readForm } from "@dustinedwards/site-runtime/body";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireArea, requireMeetingRead } from "~/lib/auth.server";
import { can, getDataAccess, isChair, runsRegistrations } from "~/lib/data-access";
import { dateRange } from "~/lib/meeting-display";
import { MEETING_ZONE, centralDay, joinMeta } from "~/lib/format";
import { TASK_VIEWS, countViews } from "~/lib/planning";
import { formError, FORM_LIMIT } from "~/lib/form.server";
import { meetingTimeline } from "~/lib/meeting-timeline";
import { summarizeRegistrations } from "~/lib/registration-summary";
import { ActivityChart } from "~/components/activity-chart-lazy";
import { closingMarks } from "~/lib/activity-chart";
import {
  ABSTRACT_STATUS_LABELS,
  EDITION_STATUSES,
  EDITION_STATUS_HELP,
  EDITION_STATUS_LABELS,
  SEASON_LABELS,
  type AbstractStatus,
  type EditionStatus,
  type Season,
} from "~/lib/vocab";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Overview"));
}

// The meeting's own dashboard: where it stands, the dates, the figures that need watching, each one a link to the page
// that holds the rest. Whoever may read the meeting opens it (a chair, an officer who sets up or runs registrations);
// each tile and button appears only for the person who may open what it leads to. The settings form is /settings.
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireMeetingRead(request, params.editionId);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const edition = await da.editions.getById(actor, params.editionId);
  const canRegistrations = runsRegistrations(actor, edition.id);
  const chairs = isChair(actor, edition.id);
  const [registrations, figures, signups, submissions, tasks] = await Promise.all([
    canRegistrations ? da.registrations.listForEdition(actor, edition.id) : null,
    chairs ? da.attention.meetingFigures(actor, edition.id) : null,
    canRegistrations ? da.registrations.signupTimes(actor, edition.id) : null,
    chairs ? da.attention.submissionTimes(actor, edition.id) : null,
    da.planning.tasks(actor, edition.id),
  ]);
  const now = Date.now();
  const marks = closingMarks(edition);
  return {
    edition,
    now,
    can: {
      settings: can(actor, "meetings"),
      registrations: canRegistrations,
      chair: chairs,
      // Where the way back leads: the meetings list for whoever sees it, else the chair's own page.
      meetings: can(actor, "meetings") || can(actor, "registrations"),
    },
    registrations: registrations ? overviewFigures(registrations) : null,
    figures,
    plan: tasks.length > 0 ? countViews(tasks, centralDay(new Date(now))) : null,
    // What the sign-up and submission charts add up, as plain numbers: the page draws them (a chart's options hold a
    // function, which a loader cannot send). Null where the person may not read them.
    signupChart: signups
      ? {
          what: "Registrations",
          times: signups,
          opensAt: edition.registrationOpensAt?.getTime() ?? null,
          marks: marks.registrations,
          now,
        }
      : null,
    submissionChart: submissions
      ? {
          what: "Abstracts",
          times: submissions,
          opensAt: edition.submissionOpensAt?.getTime() ?? null,
          marks: marks.abstracts,
          now,
        }
      : null,
  };
}

// The money tiles arrive as text: formatting here keeps the shared money module out of this route's browser chunk, so
// it stays in the one chunk the public registration pages load.
function overviewFigures(rows: Parameters<typeof summarizeRegistrations>[0]) {
  const summary = summarizeRegistrations(rows);
  const money = (cents: number) => formatMoney(cents, summary.currency);
  return {
    ...summary,
    receivedText: money(summary.received),
    billedText: money(summary.billed),
    owedText: money(summary.owed),
  };
}

// Changing the stage is the one thing the overview writes: the settings page holds every other field.
export async function action({ request, context, params }: Route.ActionArgs) {
  // jscpd:ignore-start (the same guard and form read open every meeting action, as on the settings page)
  const { actor } = await requireArea(request, "meetings");
  const form = await readForm(request, FORM_LIMIT);
  const status = String(form.get("status") ?? "");
  // jscpd:ignore-end
  if (!EDITION_STATUSES.includes(status as EditionStatus)) {
    return { error: "Choose a valid stage." };
  }
  try {
    const { env } = context.get(cloudflareContext);
    await getDataAccess(env).editions.update(actor, params.editionId, {
      status: status as EditionStatus,
    });
  } catch (error) {
    return formError(error);
  }
  return { ok: `The stage is now ${EDITION_STATUS_LABELS[status as EditionStatus]}.` };
}

// Abstracts by state: each state's tile leads to the page where that state is worked.
const ABSTRACT_STATES: Array<{ status: AbstractStatus; page: "review" | "decisions" }> = [
  { status: "submitted", page: "review" },
  { status: "under_review", page: "review" },
  { status: "revise", page: "decisions" },
  { status: "accepted", page: "decisions" },
  { status: "rejected", page: "decisions" },
  { status: "withdrawn", page: "review" },
];

export default function MeetingOverview({ loaderData }: Route.ComponentProps) {
  const {
    edition,
    now,
    can: allowed,
    registrations,
    figures,
    plan,
    signupChart,
    submissionChart,
  } = loaderData;
  const actionData = useActionData<typeof action>();
  const status = useActionStatus(actionData);
  const changing = useSending("stage");
  const base = `/admin/editions/${edition.id}`;
  const stage = edition.status as EditionStatus;
  const steps = meetingTimeline(edition, new Date(now));
  const where = [edition.venueName, edition.city].filter(Boolean).join(", ");
  const byStatus = new Map(figures?.abstracts.map((row) => [row.status, row.count]));
  const states = ABSTRACT_STATES.filter((s) => (byStatus.get(s.status) ?? 0) > 0);

  return (
    <AdminPage
      title={edition.name}
      crumbs={[
        allowed.meetings
          ? { label: "Meetings", href: "/admin" }
          : { label: "Chair Portal", href: "/chair" },
      ]}
      actions={
        <>
          {allowed.settings ? (
            <ButtonLink to={`${base}/settings`} size="sm">
              Edit Settings
            </ButtonLink>
          ) : null}
          {allowed.registrations ? (
            <ButtonLink to={`${base}/check-in`} size="sm">
              Check In Attendees
            </ButtonLink>
          ) : null}
          {allowed.registrations ? (
            <ButtonLink to={`${base}/registrations/export`} size="sm" reloadDocument>
              Download Registrations
            </ButtonLink>
          ) : null}
          {allowed.chair ? (
            <ButtonLink to={`${base}/review`} size="sm">
              Assign Reviewers
            </ButtonLink>
          ) : null}
        </>
      }
    >
      <FormStatus status={status} />

      <Stack gap={2}>
        <Text tone="muted">
          {joinMeta([
            `${edition.year} ${SEASON_LABELS[edition.season as Season]}`,
            dateRange(edition.meetingStartsAt, edition.meetingEndsAt),
            where,
          ])}
        </Text>
        <div className="cap-cluster stage-row">
          <Text as="span" weight="strong">
            Stage
          </Text>
          <EditionStatusPill status={edition.status} />
          {allowed.settings ? (
            <Form method="post" className="cap-cluster stage-form">
              <label htmlFor="status">Move To</label>
              <input type="hidden" name="intent" value="stage" />
              <NativeSelect
                id="status"
                name="status"
                defaultValue={edition.status}
                options={EDITION_STATUSES.map((value) => ({
                  value,
                  label: EDITION_STATUS_LABELS[value],
                }))}
              />
              <button type="submit" className="cap-btn" data-size="sm" disabled={changing}>
                {changing ? "Changing..." : "Change Stage"}
              </button>
            </Form>
          ) : null}
        </div>
        <Text size="small" tone="muted">
          {EDITION_STATUS_HELP[stage]}
        </Text>
      </Stack>

      {steps.length > 0 ? (
        <Stack as="section" gap={3} aria-labelledby="dates-heading">
          <Title as="h2" size={4} id="dates-heading">
            Dates
          </Title>
          <DateTimeline
            label="The Meeting's Dates, Earliest First"
            steps={steps}
            zone={MEETING_ZONE}
          />
        </Stack>
      ) : null}

      {plan ? (
        <Stack as="section" gap={3} aria-labelledby="planning-heading">
          <Title as="h2" size={4} id="planning-heading">
            Planning
          </Title>
          <StatTiles label="Planning figures" layout="balanced">
            {TASK_VIEWS.filter((v) => v.id !== "all").map((v) => (
              <StatTile
                key={v.id}
                href={`${base}/planning?show=${v.id}`}
                renderLink={routerRenderLink}
                figure={plan[v.id]}
                label={v.label}
                tone={v.id === "overdue" && plan.overdue > 0 ? "warn" : undefined}
              />
            ))}
          </StatTiles>
        </Stack>
      ) : null}

      {registrations ? (
        <Stack as="section" gap={3} aria-labelledby="registration-heading">
          <Title as="h2" size={4} id="registration-heading">
            Registration
          </Title>
          <StatTiles label="Registration figures" layout="balanced">
            <StatTile
              href={`${base}/registrations`}
              renderLink={routerRenderLink}
              figure={registrations.active}
              label="Registered"
            />
            <StatTile
              href={`${base}/registrations?show=canceled`}
              renderLink={routerRenderLink}
              figure={registrations.registered - registrations.active}
              label="Canceled"
            />
            <StatTile
              href={`${base}/registrations`}
              renderLink={routerRenderLink}
              figure={registrations.receivedText}
              label="Received"
              detail={`${registrations.billedText} billed`}
            />
            <StatTile
              href={`${base}/registrations?show=unpaid`}
              renderLink={routerRenderLink}
              figure={registrations.owedText}
              label="Balance Due"
              detail={plural(registrations.owing, "registration")}
              tone={registrations.owing > 0 ? "warn" : undefined}
            />
            <StatTile
              href={`${base}/registrations?show=refund`}
              renderLink={routerRenderLink}
              figure={registrations.refundsDue}
              label="Refunds Due"
              tone={registrations.refundsDue > 0 ? "warn" : undefined}
            />
            <StatTile
              href={`${base}/check-in`}
              renderLink={routerRenderLink}
              figure={registrations.arrived}
              unit={`of ${registrations.active}`}
              label="Checked In"
            />
          </StatTiles>
          {signupChart ? (
            <ActivityChart
              input={signupChart}
              title="Registrations Over Time"
              empty="Nobody has registered yet."
            />
          ) : null}
        </Stack>
      ) : null}

      {figures ? (
        <Stack as="section" gap={3} aria-labelledby="abstracts-heading">
          <Title as="h2" size={4} id="abstracts-heading">
            Abstracts
          </Title>
          <StatTiles label="Abstract figures" layout="balanced">
            {states.map((s) => (
              <StatTile
                key={s.status}
                href={`${base}/${s.page}`}
                renderLink={routerRenderLink}
                figure={byStatus.get(s.status) ?? 0}
                label={ABSTRACT_STATUS_LABELS[s.status]}
              />
            ))}
          </StatTiles>
          <StatTiles label="Review figures" layout="balanced" widest={1}>
            <StatTile
              href={`${base}/review?show=waiting`}
              renderLink={routerRenderLink}
              figure={figures.reviews.sent}
              unit={`of ${figures.reviews.assigned}`}
              label="Reviews In"
            />
          </StatTiles>
          {submissionChart ? (
            <ActivityChart
              input={submissionChart}
              title="Abstracts Over Time"
              empty="No abstract has been submitted yet."
            />
          ) : null}
        </Stack>
      ) : null}
    </AdminPage>
  );
}
