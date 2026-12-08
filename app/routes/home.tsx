import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink, Link } from "capsomer/react/link";
import { formatDate } from "capsomer/behavior/time";
import { useRouteLoaderData } from "react-router";
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import { pageHead, siteLd } from "~/lib/site-meta";
import type { Route } from "./+types/home";
import type { loader as rootLoader } from "~/root";
import { getDataAccess } from "~/lib/data-access";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { pagePreviewContext } from "~/lib/preview-context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { DATE_TIME } from "~/lib/format";
import { dateRange, venueLine } from "~/lib/meeting-display";
import homeStyles from "~/styles/home-officers.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

export const headers = () => publicPageHeaders();

// What a visitor came for: the next meeting (or the latest, when none is open) with its dates, place and actions, then
// the officers, the recent award recipients and the ways to reach the branch. The stored "home" page supplies only the
// title and description for search.
export async function loader({ context }: Route.LoaderArgs) {
  const preview = context.get(pagePreviewContext);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [page, upcoming, meetings, officers, recent] = await Promise.all([
    preview?.slug === "home" ? preview.page : da.pages.published("home"),
    da.editions.listUpcoming(),
    da.editions.listPublic(),
    da.branchOfficers.getPage(),
    da.awardRecipients.recent(4),
  ]);
  const latest = meetings[0] ?? null;
  let latestHasProgram = false;
  if (latest) {
    const edition = await da.editions.get(latest.slug);
    latestHasProgram = Boolean(await da.programSessions.getPublicProgram(edition.id));
  }
  return {
    page: page
      ? { title: page.title, description: page.description, searchFields: page.searchFields }
      : page,
    next: upcoming[0] ?? null,
    latest: latest ? { ...latest, hasProgram: latestHasProgram } : null,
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

export default function Home({ loaderData }: Route.ComponentProps) {
  const rootData = useRouteLoaderData<typeof rootLoader>("root");
  const settings = rootData?.settings;
  const { next, latest, recent, officers } = loaderData;
  const feature = next ?? latest;
  const registerOpen = next?.registration === "open";
  const submitOpen = next?.submission === "open";

  return (
    <Stack gap={7}>
      <Title as="h1" size={2}>
        {settings?.orgFullName ?? ""}
      </Title>

      {feature ? (
        <Stack as="section" gap={3} aria-labelledby="meeting-heading">
          <Title as="h2" size={3} id="meeting-heading">
            <Link to="/meetings">{feature.name}</Link>
          </Title>
          <Text tone="ink">
            {[
              dateRange(feature.meetingStartsAt, feature.meetingEndsAt),
              venueLine(feature.venueName, feature.city),
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          <div className="ho-actions">
            {next ? (
              <>
                {registerOpen ? (
                  <ButtonLink
                    to={`/meetings/${next.slug}/register`}
                    variant="primary"
                    data-no-prefetch
                  >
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
                    Program
                  </ButtonLink>
                ) : null}
                {latest.abstractCount > 0 ? (
                  <ButtonLink
                    to={`/meetings/${latest.slug}/abstracts`}
                    variant={latest.hasProgram ? "secondary" : "primary"}
                  >
                    Abstracts
                  </ButtonLink>
                ) : null}
              </>
            ) : null}
          </div>
          {registerOpen && next?.registrationClosesAt ? (
            <Text tone="muted">
              Registration closes {formatDate(next.registrationClosesAt, DATE_TIME)}
            </Text>
          ) : null}
          {submitOpen && next?.submissionDeadline ? (
            <Text tone="muted">Abstracts due {formatDate(next.submissionDeadline, DATE_TIME)}</Text>
          ) : null}
          {next && latest ? (
            <Text tone="muted">
              Latest meeting: <Link to={`/meetings/${latest.slug}/abstracts`}>{latest.name}</Link>
              {latest.hasProgram ? (
                <>
                  {" "}
                  (<Link to={`/meetings/${latest.slug}/program`}>program</Link>)
                </>
              ) : null}
            </Text>
          ) : null}
        </Stack>
      ) : null}

      <div className="ho-columns">
        {officers.length > 0 ? (
          <Stack as="section" gap={3} aria-labelledby="officers-heading">
            <Title as="h2" size={4} id="officers-heading">
              <Link to="/branch-officers">Branch officers</Link>
            </Title>
            <dl className="ho-people">
              {officers.map((o) => (
                <div key={`${o.role}-${o.name}`}>
                  <dt>{o.role}</dt>
                  <dd>{o.name}</dd>
                </div>
              ))}
            </dl>
          </Stack>
        ) : null}

        {recent.length > 0 ? (
          <Stack as="section" gap={3} aria-labelledby="awards-heading">
            <Title as="h2" size={4} id="awards-heading">
              <Link to="/awards">Awards</Link>
            </Title>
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
            <ul className="ho-links">
              <li>
                <Link to="/awardees">Awardees</Link>
              </li>
              <li>
                <Link to="/award-nominations">Nominations</Link>
              </li>
            </ul>
          </Stack>
        ) : null}

        <Stack as="section" gap={3} aria-labelledby="reach-heading">
          <Title as="h2" size={4} id="reach-heading">
            Contact
          </Title>
          <ul className="ho-links">
            <li>
              {settings?.contactEmail ? (
                <a href={`mailto:${settings.contactEmail}`}>{settings.contactEmail}</a>
              ) : (
                <Link to="/contact">Contact</Link>
              )}
            </li>
            {settings?.facebookUrl ? (
              <li>
                <a href={settings.facebookUrl}>Facebook group</a>
              </li>
            ) : null}
            <li>
              <Link to="/newsletters">Newsletters</Link>
            </li>
            <li>
              <Link to="/sponsorship">Sponsorship</Link>
            </li>
          </ul>
        </Stack>
      </div>
    </Stack>
  );
}
