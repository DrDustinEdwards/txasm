import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { Link } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import type { Route } from "./+types/judging";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireActor } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { JudgingEntryLines } from "~/components/judging-entry";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Judging"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  return { meetings: await getDataAccess(env).judgeScores.listMine(actor) };
}

export default function JudgingList({ loaderData }: Route.ComponentProps) {
  const { meetings } = loaderData;

  return (
    <div className="cap-column cap-stack" data-gap="6">
      <Title as="h1" size={2}>
        Judging
      </Title>
      {meetings.every((meeting) => meeting.entries.length === 0) ? (
        <Empty kind="nothing-yet" title="No presentations are assigned to you yet." />
      ) : null}
      {meetings
        .filter((meeting) => meeting.entries.length > 0)
        .map((meeting) => (
          <Stack as="section" gap={3} key={meeting.editionId}>
            <h2 className="subsection-title">{meeting.name}</h2>
            <Text size="small" tone="muted">
              {meeting.entries.filter((entry) => entry.scored).length} of {meeting.entries.length}{" "}
              scored.{" "}
              {meeting.closed
                ? "Judging is closed."
                : "You can change a score until judging closes."}
            </Text>
            <Stack as="ul" gap={3}>
              {meeting.entries.map((entry) => (
                <li key={entry.assignmentId} className="cap-panel" data-size="sm">
                  <Link to={`/judging/${entry.assignmentId}`} className="cap-panel-body cap-stack">
                    <JudgingEntryLines entry={entry} />
                    <span>
                      <Pill tone={entry.scored ? "ok" : "warn"}>
                        {entry.scored ? "Scored" : "Not scored yet"}
                      </Pill>
                    </span>
                  </Link>
                </li>
              ))}
            </Stack>
          </Stack>
        ))}
    </div>
  );
}
