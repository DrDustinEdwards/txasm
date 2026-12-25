import { useRouteLoaderData } from "react-router";
import { Stack } from "capsomer/react/stack";
import { Pill } from "capsomer/react/status";
import { Text, Title } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { dateRange } from "~/lib/meeting-display";
import type { Route } from "./+types/chair";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { refuse, requireAdminEntry } from "~/lib/auth.server";
import { can, getDataAccess } from "~/lib/data-access";
import { publicWaits } from "~/lib/data-access/program-model";
import { PublicWaits } from "~/components/public-waits";
import { EditionStatusPill } from "~/components/edition-status-pill";
import { FINISHED_STAGES } from "~/lib/data-access/attention";
import { navFor, type NavWho } from "~/lib/admin-nav";
import "~/styles/admin-home.css";
import { Link } from "capsomer/react/link";
import { AdminPage } from "~/components/admin-page";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Chair Portal"));
}

// The chair's front door: the meetings they run now, each with the pages they may open, then the finished ones. An admin, who chairs every meeting,
// comes through Access; an officer who chairs none is refused by the data access.
export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdminEntry(request);
  const { env } = context.get(cloudflareContext);
  try {
    const editions = await getDataAccess(env).editions.listForChair(actor);
    return {
      editions: editions.map((edition) => ({
        ...edition,
        waits: publicWaits(edition),
        finished: (FINISHED_STAGES as readonly string[]).includes(edition.status),
      })),
      canSetUp: can(actor, "meetings"),
    };
  } catch (error) {
    refuse(error, request, "chair");
  }
}

type Edition = Route.ComponentProps["loaderData"]["editions"][number];

const overview = (edition: Edition) => `/admin/editions/${edition.id}`;

/** A meeting still being run: its name, dates and stage, then its pages under the menu's own groups. */
function CurrentMeeting({ edition, canSetUp }: { edition: Edition; canSetUp: boolean }) {
  const who = useRouteLoaderData<NavWho>("routes/admin.layout");
  const pages = (who ? navFor(who, edition.id, "Meeting") : []).filter((page) =>
    page.id.startsWith("meeting:"),
  );
  const groups = [...new Set(pages.map((page) => page.group ?? "Meeting"))];
  return (
    <Stack as="section" gap={4} aria-labelledby={`meeting-${edition.id}`}>
      <div className="cap-spread">
        <Stack gap={1}>
          <Title as="h2" size={4} id={`meeting-${edition.id}`}>
            <Link to={overview(edition)}>{edition.name}</Link>
          </Title>
          <Dates edition={edition} />
        </Stack>
        <span className="cap-cluster">
          {edition.isTest ? <Pill tone="warn">Test</Pill> : null}
          <EditionStatusPill status={edition.status} />
        </span>
      </div>
      <PublicWaits text={edition.waits} editionId={edition.id} canSetUp={canSetUp} />
      <div className="chair-groups">
        {groups.map((title) => (
          <section key={title} aria-label={title}>
            <Title as="h3" size={5}>
              {title}
            </Title>
            <ul>
              {pages
                .filter((page) => (page.group ?? "Meeting") === title)
                .map((page) => (
                  <li key={page.id}>
                    <Link to={page.href}>{page.label}</Link>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </Stack>
  );
}

function Dates({ edition }: { edition: Edition }) {
  const when = dateRange(edition.meetingStartsAt, edition.meetingEndsAt);
  return when ? (
    <Text as="span" size="small" tone="muted">
      {when}
    </Text>
  ) : null;
}

export default function ChairIndex({ loaderData }: Route.ComponentProps) {
  const { editions, canSetUp } = loaderData;
  const past = editions.filter((edition) => edition.finished);
  // The real meeting nearest in time first, a test meeting last.
  const current = editions
    .filter((edition) => !edition.finished)
    .sort(
      (a, b) =>
        Number(a.isTest) - Number(b.isTest) ||
        (a.meetingStartsAt?.getTime() ?? Infinity) - (b.meetingStartsAt?.getTime() ?? Infinity),
    );
  return (
    <AdminPage title="Chair Portal">
      {editions.length === 0 ? (
        <Empty kind="nothing-yet" title="You do not chair a meeting yet." />
      ) : null}
      {current.map((edition) => (
        <CurrentMeeting key={edition.id} edition={edition} canSetUp={canSetUp} />
      ))}
      {past.length > 0 ? (
        <Stack as="section" gap={3} aria-labelledby="past-heading">
          <Title as="h2" size={4} id="past-heading">
            Finished Meetings
          </Title>
          <ul className="divided">
            {past.map((edition) => (
              <li key={edition.id} className="row-pad">
                <div className="cap-spread">
                  <Stack gap={1}>
                    <Text as={Link} to={overview(edition)} weight="strong">
                      {edition.name}
                    </Text>
                    <Dates edition={edition} />
                  </Stack>
                  <EditionStatusPill status={edition.status} />
                </div>
              </li>
            ))}
          </ul>
        </Stack>
      ) : null}
    </AdminPage>
  );
}
