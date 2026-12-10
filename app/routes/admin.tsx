import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { ButtonLink, Link } from "capsomer/react/link";
import { dateRange } from "~/lib/meeting-display";
import { redirect } from "react-router";
import type { Route } from "./+types/admin";
import { AdminPage } from "~/components/admin-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireActor, requireAdmin } from "~/lib/auth.server";
import { can, getDataAccess, isAdmin, isChairAnywhere, isOfficer } from "~/lib/data-access";
import { EditionStatusPill } from "~/components/edition-status-pill";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Admin"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  // An officer lands here with the pages an admin gave them; a chair who is neither has their own front door, not a 403.
  const asked = await requireActor(request);
  if (!isAdmin(asked.actor) && !isOfficer(asked.actor) && isChairAnywhere(asked.actor)) {
    throw redirect("/chair");
  }
  const { actor } = isOfficer(asked.actor) ? asked : await requireAdmin(request);
  const { env } = context.get(cloudflareContext);
  const canMeetings = can(actor, "meetings");
  const seesMeetings = canMeetings || can(actor, "registrations");
  const editions = seesMeetings ? await getDataAccess(env).editions.list(actor) : [];
  return { editions, canMeetings, seesMeetings };
}

type EditionRow = Route.ComponentProps["loaderData"]["editions"][number];

// `to` is where a meeting's name leads: its overview for whoever sets meetings up, its registrations for an officer
// who only runs those.
function MeetingList({
  label,
  rows,
  to,
}: {
  label: string;
  rows: EditionRow[];
  to: (id: string) => string;
}) {
  return (
    <Stack as="section" gap={3} aria-label={label}>
      <Title as="h2" size={4}>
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
                  <Text as={Link} to={to(edition.id)} weight="strong">
                    {edition.name}
                  </Text>
                  {where ? (
                    <Text as="span" size="small" tone="muted">
                      {where}
                    </Text>
                  ) : null}
                </Stack>
                <EditionStatusPill status={edition.status} />
              </div>
            </li>
          );
        })}
      </ul>
    </Stack>
  );
}

export default function AdminIndex({ loaderData }: Route.ComponentProps) {
  const { editions, canMeetings, seesMeetings } = loaderData;
  const to = (id: string) =>
    canMeetings ? `/admin/editions/${id}` : `/admin/editions/${id}/registrations`;
  const past = editions.filter((e) => e.status === "complete" || e.status === "archived");
  const current = editions.filter((e) => !past.includes(e));

  return (
    <AdminPage
      title="Meetings"
      actions={
        canMeetings ? (
          <ButtonLink to="/admin/editions/new" variant="primary">
            New meeting
          </ButtonLink>
        ) : undefined
      }
    >
      {!seesMeetings ? (
        <Empty kind="nothing-yet" title="Your pages are in the menu." />
      ) : editions.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No meetings yet."
          action={
            canMeetings ? (
              <ButtonLink to="/admin/editions/new">Create the first meeting</ButtonLink>
            ) : undefined
          }
        />
      ) : (
        <>
          {current.length > 0 ? (
            <MeetingList label="Being Planned or Run" rows={current} to={to} />
          ) : null}
          {past.length > 0 ? <MeetingList label="Finished" rows={past} to={to} /> : null}
        </>
      )}
    </AdminPage>
  );
}
