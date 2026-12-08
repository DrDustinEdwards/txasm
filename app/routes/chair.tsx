import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { dateRange } from "capsomer/behavior/time";
import type { Route } from "./+types/chair";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { refuse, requireActor } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { EditionStatusPill } from "~/components/edition-status-pill";
import { chairSteps } from "~/lib/chair-pages";
import { StepList } from "~/components/step-list";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Chair tools"));
}

// The chair's front door: their meetings, and under each the pages a chair may open. Any signed-in person may ask; one
// with no chair grant is told so by a 403 (the data access refuses).
export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  try {
    return { editions: await getDataAccess(env).editions.listForChair(actor) };
  } catch (error) {
    refuse(error, request, "chair");
  }
}

export default function ChairIndex({ loaderData }: Route.ComponentProps) {
  const { editions } = loaderData;
  return (
    <Stack gap={6}>
      <Stack gap={2}>
        <h1 className="page-title">Chair tools</h1>
        <Text tone="muted">
          Your meetings, and what you can do for each. Dates, fees and who has a role are set by the
          site owner.
        </Text>
      </Stack>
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
                  <div className="cap-grid" data-cols="2">
                    {chairSteps(edition.id).map((group) => (
                      <StepList key={group.title} title={group.title} steps={group.steps} />
                    ))}
                  </div>
                </Stack>
              </li>
            );
          })}
        </ul>
      )}
    </Stack>
  );
}
