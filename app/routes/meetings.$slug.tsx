import "capsomer/breadcrumb.css";
import "~/styles/meetings.css";
import { redirect } from "react-router";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink, routerRenderLink } from "capsomer/react/link";
import { Breadcrumb } from "capsomer/react/breadcrumb";
import type { Route } from "./+types/meetings.$slug";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { getDataAccess } from "~/lib/data-access";
import { pastMeetings } from "~/lib/meeting-archive.server";
import {
  abstractContents,
  abstractsLabel,
  groupByTopic,
  untopicedLabelOf,
} from "~/lib/meeting-display";
import { pageHead, siteNameOf } from "~/lib/site-meta";
import { AbstractContents } from "~/components/abstract-contents";
import { RegistrationInfo } from "~/components/registration-info";
import { registrationInfo } from "~/lib/registration-info.server";
import { testMeetingContext } from "~/lib/test-meeting-guard.server";

export const headers = () => publicPageHeaders();

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  const m = loaderData && "meeting" in loaderData ? loaderData.meeting : null;
  return pageHead(matches, {
    path: location.pathname,
    name: m?.label ?? "Meeting",
    description: m
      ? `The ${m.label} of the ${siteNameOf(matches)}${m.where ? `, ${m.where}` : ""}: its abstracts, program, and abstract book.`
      : `A ${siteNameOf(matches)} meeting.`,
  });
}

// One meeting's page: its dates and place, and everything there is to read from it. The Meetings page lists them all;
// the next meeting's page is Registration Information.
export async function loader({ context, params }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  // A test meeting the guard let this visitor into has no archive entry: its page is its registration information, which
  // leads to registering, submitting, its program and its abstracts.
  if (context.get(testMeetingContext)?.slug === params.slug) {
    return { test: await registrationInfo(da, await da.editions.get(params.slug), null) };
  }
  const [meetings, upcoming] = await Promise.all([
    pastMeetings(da, { slug: params.slug }),
    da.editions.listUpcoming(),
  ]);
  if (upcoming[0]?.slug === params.slug) throw redirect("/registration");
  const [meeting] = meetings;
  if (!meeting) throw new Response("Not found", { status: 404 });
  const listing =
    meeting.abstracts > 0 ? await da.publicAbstracts.listForEdition(meeting.slug) : null;
  const contents = listing
    ? abstractContents(groupByTopic(listing.abstracts), untopicedLabelOf(listing.abstracts))
    : null;
  return { test: null, meeting, contents };
}

export default function Meeting({ loaderData }: Route.ComponentProps) {
  if (loaderData.test) return <RegistrationInfo {...loaderData.test} />;
  const { meeting: m, contents } = loaderData;
  const abstracts = `/meetings/${m.slug}/abstracts`;
  const reading = [
    ...(m.abstracts > 0 ? [{ label: abstractsLabel(m.abstracts), href: abstracts }] : []),
    ...[m.program, m.book].filter((d) => d !== null),
  ];
  return (
    <Stack gap={6}>
      <Breadcrumb
        renderLink={routerRenderLink}
        items={[
          { label: "Home", href: "/" },
          { label: "Meetings", href: "/meetings" },
          { label: m.label },
        ]}
      />
      <Stack as="header" gap={3}>
        <Title as="h1" size={2}>
          {m.label}
        </Title>
        {m.when || m.where ? (
          <Text tone="muted">{[m.when, m.where].filter(Boolean).join(" · ")}</Text>
        ) : null}
        {reading.length > 0 ? (
          <div className="cap-cluster">
            {reading.map((r, i) => (
              <ButtonLink key={r.href} to={r.href} variant={i === 0 ? "primary" : undefined}>
                {r.label}
              </ButtonLink>
            ))}
          </div>
        ) : null}
      </Stack>
      {contents ? <AbstractContents contents={contents} base={abstracts} /> : null}
    </Stack>
  );
}
