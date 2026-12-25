import { Banner } from "capsomer/react/banner";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { Panel } from "capsomer/react/panel";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import type { Route } from "./+types/judging";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireActor } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { JudgingEntryLines } from "~/components/judging-entry";
import "~/styles/member.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "My Judging"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  return {
    meetings: await getDataAccess(env).judgeScores.listMine(actor),
    saved: new URL(request.url).searchParams.has("saved"),
  };
}

export default function JudgingList({ loaderData }: Route.ComponentProps) {
  const { meetings, saved } = loaderData;

  return (
    <div className="member-page">
      <Title as="h1" size={2}>
        My Judging
      </Title>
      {saved ? <Banner tone="ok">Your scores were saved.</Banner> : null}
      {meetings.every((meeting) => meeting.entries.length === 0) ? (
        <Empty kind="nothing-yet" title="No presentations are assigned to you yet." />
      ) : null}
      {meetings
        .filter((meeting) => meeting.entries.length > 0)
        .map((meeting) => (
          <Stack as="section" gap={3} key={meeting.editionId}>
            <Title as="h2" size={4}>
              {meeting.name}
            </Title>
            <Text size="small" tone="muted">
              {meeting.entries.filter((entry) => entry.scored).length} of {meeting.entries.length}{" "}
              scored{meeting.closed ? ". Judging is closed." : ""}
            </Text>
            <Stack as="ul" gap={3}>
              {meeting.entries.map((entry) => (
                <li key={entry.assignmentId}>
                  <Panel href={`/judging/${entry.assignmentId}`} size="sm">
                    <Stack gap={2}>
                      <JudgingEntryLines entry={entry} />
                      <span>
                        <Pill tone={entry.scored ? "ok" : "warn"}>
                          {entry.scored ? "Scored" : "Not scored yet"}
                        </Pill>
                      </span>
                    </Stack>
                  </Panel>
                </li>
              ))}
            </Stack>
          </Stack>
        ))}
    </div>
  );
}
