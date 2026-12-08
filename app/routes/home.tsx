import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Panel } from "capsomer/react/panel";
import { ButtonLink, Link } from "capsomer/react/link";
import { dateRange, formatDate } from "capsomer/behavior/time";
import { useRouteLoaderData } from "react-router";
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import { pageHead, siteLd } from "~/lib/site-meta";
import type { Route } from "./+types/home";
import type { loader as rootLoader } from "~/root";
import { getDataAccess } from "~/lib/data-access";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { pagePreviewContext } from "~/lib/preview-context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { RichText } from "capsomer/react/trusted-html";
import { wrapRendered } from "@drdustinedwards/site-helpers/stored-render";
import { joinParts } from "~/lib/format";
import { SEASON_LABELS } from "~/lib/vocab";
import homeStyles from "~/styles/home-officers.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

export const headers = () => publicPageHeaders();

// The owner's home text (the "home" page, written in Carrel) with what a visitor came for beside it: the next
// meeting and how to join it, the latest meeting's program and abstracts, the awards and the officers. Every
// block draws only from the data and is left out when the data holds nothing for it.
export async function loader({ context }: Route.LoaderArgs) {
  const preview = context.get(pagePreviewContext);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [page, upcoming, meetings, awards, officers] = await Promise.all([
    preview?.slug === "home" ? preview.page : da.pages.published("home"),
    da.editions.listUpcoming(),
    da.editions.listPublic(),
    da.awards.listAll(),
    da.branchOfficers.getPage(),
  ]);
  const latest = meetings[0] ?? null;
  let latestHasProgram = false;
  if (latest) {
    const edition = await da.editions.get(latest.slug);
    latestHasProgram = Boolean(await da.programSessions.getPublicProgram(edition.id));
  }
  return {
    page,
    next: upcoming[0] ?? null,
    latest: latest ? { ...latest, hasProgram: latestHasProgram } : null,
    awards: awards.map((a) => ({ slug: a.slug, name: a.name })),
    officers: officers.officers.map((o) => ({ role: o.role, name: o.name })),
  };
}

export function meta({ matches, loaderData }: Route.MetaArgs) {
  return [
    ...pageHead(matches, {
      path: "/",
      name: loaderData?.page?.title ?? "Texas Branch ASM",
      description:
        loaderData?.page?.description ||
        "The Texas Branch of the American Society for Microbiology: meetings, abstracts, awards and newsletters.",
      fullTitle: true,
      search: loaderData?.page?.searchFields,
    }),
    jsonLd(siteLd()),
  ];
}

function meetingWhen(starts: Date | null, ends: Date | null): string {
  return dateRange(starts, ends) ?? "";
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const rootData = useRouteLoaderData<typeof rootLoader>("root");
  const settings = rootData?.settings;
  const { page, next, latest, awards, officers } = loaderData;

  return (
    <Stack gap={7}>
      <Stack as="header" gap={4}>
        <Title as="h1" size={2}>
          {settings?.orgFullName ?? ""}
        </Title>
        {settings?.tagline ? (
          <Text size="lead" tone="ink" className="cap-measure">
            {settings.tagline}
          </Text>
        ) : null}
        {page ? (
          <RichText
            className="page-prose"
            html={wrapRendered(page.html, page.renderVersion)}
            measure
          />
        ) : null}
      </Stack>

      <div className="ho-home-grid">
        {next ? (
          <Panel title="Next meeting" level={2} className="ho-next">
            <Stack gap={4}>
              <div>
                <Title as="h3" size={3}>
                  {next.name}
                </Title>
                <Text tone="muted">
                  {joinParts([
                    meetingWhen(next.meetingStartsAt, next.meetingEndsAt),
                    joinParts([next.venueName, next.city]),
                  ])}
                </Text>
              </div>
              <div className="ho-actions">
                {next.registration === "open" ? (
                  <ButtonLink to={`/meetings/${next.slug}/register`} variant="primary">
                    {next.registrationClosesAt
                      ? `Register by ${formatDate(next.registrationClosesAt, { style: "medium" })}`
                      : "Register"}
                  </ButtonLink>
                ) : null}
                {next.submission === "open" ? (
                  <ButtonLink
                    to={`/submit/${next.slug}`}
                    variant={next.registration === "open" ? "secondary" : "primary"}
                  >
                    {next.submissionDeadline
                      ? `Submit an abstract by ${formatDate(next.submissionDeadline, { style: "medium" })}`
                      : "Submit an abstract"}
                  </ButtonLink>
                ) : null}
              </div>
            </Stack>
          </Panel>
        ) : null}

        {latest ? (
          <Panel title={next ? "Latest meeting" : "Most recent meeting"} level={2}>
            <Stack gap={3}>
              <div>
                <Title as="h3" size={4}>
                  {latest.name}
                </Title>
                <Text size="small" tone="muted">
                  {joinParts([
                    meetingWhen(latest.meetingStartsAt, latest.meetingEndsAt),
                    joinParts([latest.venueName, latest.city]),
                  ])}
                </Text>
              </div>
              <ul className="ho-links">
                {latest.hasProgram ? (
                  <li>
                    <Link to={`/meetings/${latest.slug}/program`}>
                      {SEASON_LABELS[latest.season]} {latest.year} program
                    </Link>
                  </li>
                ) : null}
                {latest.abstractCount > 0 ? (
                  <li>
                    <Link to={`/meetings/${latest.slug}/abstracts`}>
                      {latest.abstractCount} abstracts
                    </Link>
                  </li>
                ) : null}
                <li>
                  <Link to="/meetings">All meetings and abstract search</Link>
                </li>
              </ul>
            </Stack>
          </Panel>
        ) : null}
      </div>

      {awards.length > 0 ? (
        <Panel title="Awards" level={2}>
          <ul className="ho-links ho-columns">
            {awards.map((a) => (
              <li key={a.slug}>
                <Link to={`/awards/${a.slug}`}>{a.name}</Link>
              </li>
            ))}
            <li>
              <Link to="/awardees">Past awardees</Link>
            </li>
            <li>
              <Link to="/award-nominations">Nominate someone</Link>
            </li>
          </ul>
        </Panel>
      ) : null}

      <div className="ho-home-grid">
        {officers.length > 0 ? (
          <Panel title="Branch officers" level={2}>
            <dl className="ho-people">
              {officers.map((o) => (
                <div key={`${o.role}-${o.name}`}>
                  <dt>{o.role}</dt>
                  <dd>{o.name}</dd>
                </div>
              ))}
            </dl>
            <p className="ho-more">
              <Link to="/branch-officers">Contact details and past officers</Link>
            </p>
          </Panel>
        ) : null}

        <Panel title="Reach the branch" level={2}>
          <ul className="ho-links">
            <li>
              <Link to="/contact">Send a message</Link>
            </li>
            {settings?.contactEmail ? (
              <li>
                <a href={`mailto:${settings.contactEmail}`}>{settings.contactEmail}</a>
              </li>
            ) : null}
            {settings?.facebookUrl ? (
              <li>
                <a href={settings.facebookUrl}>Facebook group</a>
              </li>
            ) : null}
            <li>
              <Link to="/newsletters">Newsletters</Link>
            </li>
            <li>
              <Link to="/sponsorship">Sponsor a meeting</Link>
            </li>
          </ul>
        </Panel>
      </div>
    </Stack>
  );
}
