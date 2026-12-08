import { Stack } from "capsomer/react/stack";
import { DATE_RANGE } from "~/lib/format";
import { Text, Title } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { ButtonLink, Link } from "capsomer/react/link";
import { dateRange } from "capsomer/behavior/time";
import { redirect } from "react-router";
import type { Route } from "./+types/admin";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireActor, requireAdmin } from "~/lib/auth.server";
import { getDataAccess, isAdmin, isChairAnywhere } from "~/lib/data-access";
import { EditionStatusPill } from "~/components/edition-status-pill";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Admin"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  // A chair who is not an admin has their own front door, not a 403.
  const asked = await requireActor(request);
  if (!isAdmin(asked.actor) && isChairAnywhere(asked.actor)) throw redirect("/chair");
  const { actor } = await requireAdmin(request);
  const { env } = context.get(cloudflareContext);
  const editions = await getDataAccess(env).editions.list(actor);
  return { editions };
}

type EditionRow = Route.ComponentProps["loaderData"]["editions"][number];

function MeetingList({ label, rows }: { label: string; rows: EditionRow[] }) {
  return (
    <Stack as="section" gap={3} aria-label={label}>
      <Title as="h2" size={4}>
        {label}
      </Title>
      <ul className="divided">
        {rows.map((edition) => {
          const when = dateRange(edition.meetingStartsAt, edition.meetingEndsAt, DATE_RANGE);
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
  const { editions } = loaderData;
  const past = editions.filter((e) => e.status === "complete" || e.status === "archived");
  const current = editions.filter((e) => !past.includes(e));

  return (
    <Stack gap={6}>
      <div className="cap-spread">
        <h1 className="page-title">Meetings</h1>
        <ButtonLink to="/admin/editions/new" variant="primary">
          New meeting
        </ButtonLink>
      </div>

      {editions.length === 0 ? (
        <Empty
          kind="nothing-yet"
          title="No meetings yet."
          action={<ButtonLink to="/admin/editions/new">Create the first meeting</ButtonLink>}
        />
      ) : (
        <>
          {current.length > 0 ? <MeetingList label="Being planned or run" rows={current} /> : null}
          {past.length > 0 ? <MeetingList label="Finished" rows={past} /> : null}
        </>
      )}
    </Stack>
  );
}
