import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Hero } from "capsomer/react/hero";
import { StatTile, StatTiles } from "capsomer/react/stat-tile";
import { routerRenderLink } from "capsomer/react/link";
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
import { DATE_RANGE, DATE_TIME, joinParts } from "~/lib/format";
import { withoutWaitingLine } from "~/lib/home-copy";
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
  const [page, upcoming, meetings, awards, officers, trail, recipientCount, recent] =
    await Promise.all([
      preview?.slug === "home" ? preview.page : da.pages.published("home"),
      da.editions.listUpcoming(),
      da.editions.listPublic(),
      da.awards.listAll(),
      da.branchOfficers.getPage(),
      da.trail.summary(),
      da.awardRecipients.count(),
      da.awardRecipients.recent(4),
    ]);
  const latest = meetings[0] ?? null;
  let latestHasProgram = false;
  if (latest) {
    const edition = await da.editions.get(latest.slug);
    latestHasProgram = Boolean(await da.programSessions.getPublicProgram(edition.id));
  }
  return {
    page: page ? { ...page, html: withoutWaitingLine(page.html, upcoming.length > 0) } : page,
    next: upcoming[0] ?? null,
    latest: latest ? { ...latest, hasProgram: latestHasProgram } : null,
    facts: {
      meetings: trail?.meetings ?? 0,
      cities: trail?.cities ?? 0,
      firstYear: trail?.firstYear ?? null,
      abstracts: meetings.reduce((sum, m) => sum + m.abstractCount, 0),
      awards: awards.length,
      recipients: recipientCount,
    },
    recent: recent.map((r) => ({
      id: r.id,
      name: r.personName,
      award: r.awardName,
      awardSlug: r.awardSlug,
      year: r.year,
    })),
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
  return dateRange(starts, ends, DATE_RANGE) ?? "";
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const rootData = useRouteLoaderData<typeof rootLoader>("root");
  const settings = rootData?.settings;
  const { page, next, latest, facts, recent, officers } = loaderData;
  const feature = next ?? latest;
  const registerOpen = next?.registration === "open";
  const submitOpen = next?.submission === "open";

  const featureCard = feature ? (
    <section className="ho-feature" aria-labelledby="feature-heading">
      <Text size="small" tone="muted" weight="strong" className="ho-eyebrow">
        {next ? "Next meeting" : "Latest meeting"}
      </Text>
      <Title as="h2" size={3} id="feature-heading">
        {feature.name}
      </Title>
      <Text tone="ink">
        {joinParts([
          meetingWhen(feature.meetingStartsAt, feature.meetingEndsAt),
          joinParts([feature.venueName, feature.city]),
        ])}
      </Text>
      <div className="ho-actions">
        {next ? (
          <>
            {registerOpen ? (
              <ButtonLink to={`/meetings/${next.slug}/register`} variant="primary" data-no-prefetch>
                Register
              </ButtonLink>
            ) : null}
            {submitOpen ? (
              <ButtonLink
                to={`/submit/${next.slug}`}
                variant={registerOpen ? "secondary" : "primary"}
              >
                Submit an abstract
              </ButtonLink>
            ) : null}
            {!registerOpen && !submitOpen ? (
              <ButtonLink to="/meetings" variant="primary">
                Meeting details
              </ButtonLink>
            ) : null}
          </>
        ) : latest ? (
          <>
            {latest.hasProgram ? (
              <ButtonLink to={`/meetings/${latest.slug}/program`} variant="primary">
                {SEASON_LABELS[latest.season]} {latest.year} program
              </ButtonLink>
            ) : null}
            {latest.abstractCount > 0 ? (
              <ButtonLink
                to={`/meetings/${latest.slug}/abstracts`}
                variant={latest.hasProgram ? "secondary" : "primary"}
              >
                {latest.abstractCount} abstracts
              </ButtonLink>
            ) : null}
          </>
        ) : null}
      </div>
      {registerOpen && next?.registrationClosesAt ? (
        <p className="ho-latest">
          Registration closes {formatDate(next.registrationClosesAt, DATE_TIME)}.
        </p>
      ) : null}
      {submitOpen && next?.submissionDeadline ? (
        <p className="ho-latest">
          Abstracts are due {formatDate(next.submissionDeadline, DATE_TIME)}.
        </p>
      ) : null}
      {next && latest ? (
        <p className="ho-latest">
          Latest meeting: <Link to={`/meetings/${latest.slug}/abstracts`}>{latest.name}</Link>
          {latest.hasProgram ? (
            <>
              {" "}
              (<Link to={`/meetings/${latest.slug}/program`}>program</Link>)
            </>
          ) : null}
        </p>
      ) : null}
    </section>
  ) : null;

  const tiles = [
    facts.meetings > 0 && {
      key: "meetings",
      label: "Meetings held",
      figure: facts.meetings,
      detail: [
        facts.cities > 0 ? `in ${facts.cities} cities` : "",
        facts.firstYear ? `since ${facts.firstYear}` : "",
      ]
        .filter(Boolean)
        .join(" "),
      href: "/trail",
    },
    facts.abstracts > 0 && {
      key: "abstracts",
      label: "Abstracts in the archive",
      figure: facts.abstracts.toLocaleString("en-US"),
      detail: "Search by author, title or topic",
      href: "/meetings",
    },
    facts.awards > 0 && {
      key: "awards",
      label: "Awards",
      figure: facts.awards,
      detail: "For students and members",
      href: "/awards",
    },
    facts.recipients > 0 && {
      key: "recipients",
      label: "Award recipients",
      figure: facts.recipients.toLocaleString("en-US"),
      detail: "Listed by year",
      href: "/awardees",
    },
  ].filter((t) => t !== false);

  return (
    <Stack gap={9}>
      <Hero
        title={settings?.orgFullName ?? ""}
        lead={settings?.tagline || undefined}
        aside={featureCard ?? undefined}
        className="ho-hero"
      >
        {page ? (
          <RichText
            className="page-prose"
            html={wrapRendered(page.html, page.renderVersion)}
            measure
          />
        ) : null}
      </Hero>

      {tiles.length > 0 ? (
        <div className="ho-facts">
          <StatTiles label="The branch in numbers" layout="grid">
            {tiles.map((t) => (
              <StatTile
                key={t.key}
                label={t.label}
                figure={t.figure}
                detail={t.detail}
                href={t.href}
                renderLink={routerRenderLink}
              />
            ))}
          </StatTiles>
        </div>
      ) : null}

      {facts.awards > 0 ? (
        <Stack as="section" gap={4} aria-labelledby="awards-heading">
          <Title as="h2" size={3} id="awards-heading">
            Awards
          </Title>
          <Text className="cap-measure">
            The branch gives {facts.awards} awards, and {facts.recipients.toLocaleString("en-US")}{" "}
            recipients are listed.
          </Text>
          {recent.length > 0 ? (
            <ul className="ho-recent">
              {recent.map((r) => (
                <li key={r.id}>
                  <strong>{r.name}</strong>
                  <span>
                    <Link to={`/awards/${r.awardSlug}`}>{r.award}</Link>{" "}
                    <span className="ho-nowrap">({r.year})</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="ho-actions">
            <ButtonLink to="/awards" variant="secondary">
              All awards
            </ButtonLink>
            <ButtonLink to="/awardees" variant="secondary">
              Find a recipient
            </ButtonLink>
            <ButtonLink to="/award-nominations" variant="secondary">
              Nominate someone
            </ButtonLink>
          </div>
        </Stack>
      ) : null}

      <div className="ho-closing">
        {officers.length > 0 ? (
          <Stack as="section" gap={3} aria-labelledby="officers-heading">
            <Title as="h2" size={4} id="officers-heading">
              Branch officers
            </Title>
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
          </Stack>
        ) : null}

        <Stack as="section" gap={3} aria-labelledby="reach-heading">
          <Title as="h2" size={4} id="reach-heading">
            Reach the branch
          </Title>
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
        </Stack>
      </div>
    </Stack>
  );
}
