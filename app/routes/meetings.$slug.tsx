import { Fragment } from "react";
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
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import { meetingLd, pageHead, siteLabels, siteNameOf } from "~/lib/site-meta";
import { AbstractContents } from "~/components/abstract-contents";
import { RegistrationInfo } from "~/components/registration-info";
import { registrationInfo } from "~/lib/registration-info.server";
import { testMeetingContext } from "~/lib/test-meeting-guard.server";

export const headers = () => publicPageHeaders();

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  const info = loaderData?.info;
  if (info && !info.isTest) {
    const event = meetingLd(siteLabels(matches), info.meeting, location.pathname);
    const head = pageHead(matches, {
      path: location.pathname,
      name: info.meeting.name,
      description:
        info.page?.description ||
        `Registration fees, deadlines, and abstract submission for the ${info.meeting.name}.`,
      search: info.page?.searchFields,
    });
    return event ? [...head, jsonLd(event)] : head;
  }
  const m = loaderData?.meeting;
  return pageHead(matches, {
    path: location.pathname,
    name: m?.label ?? "Meeting",
    description: m
      ? `The ${m.label} of the ${siteNameOf(matches)}${m.where ? `, ${m.where}` : ""}: its abstracts, program, and abstract book.`
      : `A ${siteNameOf(matches)} meeting.`,
  });
}

// One meeting's page: its dates and place, and everything there is to read from it. The Meetings page lists them all;
// the next meeting's page is Registration Information, and a meeting after the next one shows its own here.
export async function loader({ context, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  // A test meeting the guard let this visitor into has no archive entry: its page is its registration information, which
  // leads to registering, submitting, its program and its abstracts.
  const information = async (isTest: boolean) => ({
    info: {
      isTest,
      ...(await registrationInfo(da, env, await da.editions.get(params.slug), null)),
    },
    meeting: null,
    contents: null,
  });
  if (context.get(testMeetingContext)?.slug === params.slug) return information(true);
  const [meetings, upcoming] = await Promise.all([
    pastMeetings(da, { slug: params.slug }),
    da.editions.listUpcoming(),
  ]);
  if (upcoming[0]?.slug === params.slug) throw redirect("/registration");
  if (upcoming.some((m) => m.slug === params.slug)) return information(false);
  const [meeting] = meetings;
  if (!meeting) throw new Response("Not found", { status: 404 });
  const listing =
    meeting.abstracts > 0 ? await da.publicAbstracts.listForEdition(meeting.slug) : null;
  const contents = listing
    ? abstractContents(groupByTopic(listing.abstracts), untopicedLabelOf(listing.abstracts))
    : null;
  return { info: null, meeting, contents };
}

export default function Meeting({ loaderData }: Route.ComponentProps) {
  if (loaderData.info) return <RegistrationInfo {...loaderData.info} />;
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
              <Fragment key={r.href}>
                {/* The space keeps the labels apart in the page's Markdown copy, which reads no CSS. */}
                {i > 0 ? " " : null}
                <ButtonLink to={r.href} variant={i === 0 ? "primary" : undefined}>
                  {r.label}
                </ButtonLink>
              </Fragment>
            ))}
          </div>
        ) : null}
      </Stack>
      {contents ? <AbstractContents contents={contents} base={abstracts} /> : null}
    </Stack>
  );
}
