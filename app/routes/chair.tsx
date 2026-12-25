import { Stack } from "capsomer/react/stack";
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
import { chairSteps } from "~/lib/chair-pages";
import { Link } from "capsomer/react/link";
import { AdminPage } from "~/components/admin-page";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Chair Portal"));
}

// The chair's front door: their meetings, and under each the pages a chair may open. An admin, who chairs every meeting,
// comes through Access; an officer who chairs none is refused by the data access.
export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdminEntry(request);
  const { env } = context.get(cloudflareContext);
  try {
    const editions = await getDataAccess(env).editions.listForChair(actor);
    return {
      editions: editions.map((edition) => ({ ...edition, waits: publicWaits(edition) })),
      canSetUp: can(actor, "meetings"),
    };
  } catch (error) {
    refuse(error, request, "chair");
  }
}

export default function ChairIndex({ loaderData }: Route.ComponentProps) {
  const { editions, canSetUp } = loaderData;
  return (
    <AdminPage title="Chair Portal">
      {editions.length === 0 ? (
        <Empty kind="nothing-yet" title="You do not chair a meeting yet." />
      ) : (
        <ul className="divided">
          {editions.map((edition) => {
            const when = dateRange(edition.meetingStartsAt, edition.meetingEndsAt);
            return (
              <li key={edition.id} className="row-pad">
                <Stack gap={3}>
                  <div className="cap-spread">
                    <Stack gap={1}>
                      <Title as="h2" size={4}>
                        {edition.name}
                      </Title>
                      {when ? (
                        <Text as="span" size="small" tone="muted">
                          {when}
                        </Text>
                      ) : null}
                    </Stack>
                    <EditionStatusPill status={edition.status} />
                  </div>
                  <PublicWaits text={edition.waits} editionId={edition.id} canSetUp={canSetUp} />
                  <div className="cap-grid" data-cols="2">
                    {chairSteps(edition.id).map((group) => (
                      <Stack key={group.title} gap={2}>
                        <Title as="h3" size={5}>
                          {group.title}
                        </Title>
                        <ul className="divided">
                          {group.steps.map((step) => (
                            <li key={step.to} className="row-pad">
                              <Link to={step.to}>{step.label}</Link>
                            </li>
                          ))}
                        </ul>
                      </Stack>
                    ))}
                  </div>
                </Stack>
              </li>
            );
          })}
        </ul>
      )}
    </AdminPage>
  );
}
