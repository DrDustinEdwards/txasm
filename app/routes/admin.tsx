import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { StatTile, StatTiles } from "capsomer/react/stat-tile";
import { ButtonLink, Link, routerRenderLink } from "capsomer/react/link";
import "capsomer/stat-tile.css";
import { dateRange } from "~/lib/meeting-display";
import { redirect, useActionData } from "react-router";
import { Pill } from "capsomer/react/status";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { formError } from "~/lib/form.server";
import type { Route } from "./+types/admin";
import { AdminPage } from "~/components/admin-page";
import { IntentForm } from "~/components/intent-form";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { asAdmin, requireAdmin, requireRoster } from "~/lib/auth.server";
import {
  can,
  getDataAccess,
  isAdmin,
  isChairAnywhere,
  isOfficer,
  runsRegistrations,
} from "~/lib/data-access";
import { attentionTiles } from "~/lib/admin-attention";
import { centralDay, formatDeadline } from "~/lib/format";
import { daysBetween } from "~/lib/planning";
import { nextDeadline } from "~/lib/meeting-timeline";
import { FINISHED_STAGES } from "~/lib/data-access/attention";
import { EditionStatusPill } from "~/components/edition-status-pill";
import "~/styles/admin-home.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Home"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  // An officer lands here with the pages an admin gave them; a chair who is neither has their own front door, not a 403.
  const asked = await requireRoster(request);
  if (!isAdmin(asked.actor) && !isOfficer(asked.actor) && isChairAnywhere(asked.actor)) {
    throw redirect("/chair");
  }
  const { actor } = isOfficer(asked.actor) ? asked : await asAdmin(request, asked);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const canMeetings = can(actor, "meetings");
  const seesMeetings = canMeetings || can(actor, "registrations");
  const now = new Date();
  // Four independent reads at most, whatever the number of meetings: the meetings, what waits in them, the names the
  // matching left alone, and (inside attention.home) the counts in a fixed number of queries.
  const [editions, attention, unlinkedNames] = await Promise.all([
    seesMeetings ? da.editions.list(actor) : [],
    da.attention.home(actor, now),
    can(actor, "people") ? da.people.countUnlinkedNames(actor) : null,
  ]);
  const tiles = attentionTiles(attention, {
    namesToReview: unlinkedNames,
  });
  // The soonest closing date of a real meeting still being run that the person may open.
  const deadline =
    editions
      .filter((e) => !e.isTest && !(FINISHED_STAGES as readonly string[]).includes(e.status))
      .flatMap((e) => {
        const next = nextDeadline(e, now);
        return next ? [{ edition: e, next }] : [];
      })
      .sort((a, b) => a.next.at.getTime() - b.next.at.getTime())[0] ?? null;
  return {
    editions,
    canMeetings,
    seesMeetings,
    admin: isAdmin(actor),
    tiles,
    deadline: deadline
      ? {
          label: deadline.next.label,
          when: formatDeadline(deadline.next.at) ?? "",
          days: Math.max(0, daysBetween(centralDay(now), centralDay(deadline.next.at))),
          editionName: deadline.edition.name,
          to: canMeetings
            ? `/admin/editions/${deadline.edition.id}/settings`
            : runsRegistrations(actor, deadline.edition.id)
              ? `/admin/editions/${deadline.edition.id}/registrations`
              : `/admin/editions/${deadline.edition.id}`,
        }
      : null,
  };
}

// Admins only: a new test meeting with example settings, ready to try (docs/test-meeting.md).
export async function action({ request, context }: Route.ActionArgs) {
  const { actor } = await requireAdmin(request);
  try {
    const created = await getDataAccess(context.get(cloudflareContext).env).testMeetings.create(
      actor,
    );
    return redirect(`/admin/editions/${created.id}`);
  } catch (error) {
    return formError(error);
  }
}

type EditionRow = Route.ComponentProps["loaderData"]["editions"][number];

// A meeting's name leads to its overview, which an officer who only runs registrations may read too.
function MeetingList({ label, rows }: { label: string; rows: EditionRow[] }) {
  return (
    <Stack as="section" gap={3} aria-label={label}>
      <Title as="h3" size={6}>
        {label}
      </Title>
      <ul className="divided">
        {rows.map((edition) => {
          const when = dateRange(edition.meetingStartsAt, edition.meetingEndsAt);
          const where = [when, edition.city].filter(Boolean).join(" · ");
          return (
            <li key={edition.id} className="row-pad">
              <div className="cap-spread">
                <Stack gap={1}>
                  <Text as={Link} to={`/admin/editions/${edition.id}`} weight="strong">
                    {edition.name}
                  </Text>
                  {where ? (
                    <Text as="span" size="small" tone="muted">
                      {where}
                    </Text>
                  ) : null}
                </Stack>
                <span className="cap-cluster">
                  {edition.isTest ? <Pill tone="warn">Test</Pill> : null}
                  <EditionStatusPill status={edition.status} />
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </Stack>
  );
}

export default function AdminHome({ loaderData }: Route.ComponentProps) {
  const { editions, canMeetings, seesMeetings, admin, tiles, deadline } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const past = editions.filter((e) => e.status === "complete" || e.status === "archived");
  // The real meeting nearest in time first, a test meeting last; the finished ones stay newest first, as the data access lists them.
  const current = editions
    .filter((e) => !past.includes(e))
    .sort(
      (a, b) =>
        Number(a.isTest) - Number(b.isTest) ||
        (a.meetingStartsAt?.getTime() ?? Infinity) - (b.meetingStartsAt?.getTime() ?? Infinity),
    );

  return (
    <AdminPage
      title="Home"
      actions={
        canMeetings ? (
          <span className="cap-cluster">
            {admin ? (
              <IntentForm
                intent="create-test"
                submit="New Test Meeting"
                busy="Creating..."
                inline
                quiet
              />
            ) : null}
            <ButtonLink to="/admin/editions/new" variant="primary">
              New Meeting
            </ButtonLink>
          </span>
        ) : undefined
      }
    >
      <FormStatus status={status} />
      <Stack as="section" gap={4} aria-labelledby="needs-heading">
        <Title as="h2" size={4} id="needs-heading">
          Needs Attention
        </Title>
        {tiles.length === 0 ? (
          <Text>Nothing needs your attention.</Text>
        ) : (
          <StatTiles label="What needs attention" layout="balanced" widest={4}>
            {tiles.map((tile) => (
              <StatTile
                key={tile.id}
                href={tile.to}
                renderLink={routerRenderLink}
                figure={tile.count}
                label={tile.label}
                detail={tile.detail}
                tone={tile.tone === "info" ? undefined : tile.tone}
              />
            ))}
          </StatTiles>
        )}
        {deadline ? (
          <p className="next-deadline">
            <Text as="span" weight="strong">
              Next deadline:
            </Text>{" "}
            <Link to={deadline.to}>
              {deadline.label}, {deadline.when}
            </Link>{" "}
            <Text as="span" tone="muted">
              {deadline.days === 0
                ? "today"
                : deadline.days === 1
                  ? "in 1 day"
                  : `in ${deadline.days} days`}{" "}
              · {deadline.editionName}
            </Text>
          </p>
        ) : null}
      </Stack>

      {seesMeetings ? (
        <Stack as="section" gap={4} aria-labelledby="meetings-heading">
          <Title as="h2" size={4} id="meetings-heading">
            Meetings
          </Title>
          {editions.length === 0 ? (
            <Empty
              kind="nothing-yet"
              title="No meetings yet."
              action={
                canMeetings ? (
                  <ButtonLink to="/admin/editions/new">Create the First Meeting</ButtonLink>
                ) : undefined
              }
            />
          ) : (
            <>
              {current.length > 0 ? <MeetingList label="Current" rows={current} /> : null}
              {past.length > 0 ? <MeetingList label="Finished" rows={past} /> : null}
            </>
          )}
        </Stack>
      ) : null}
    </AdminPage>
  );
}
