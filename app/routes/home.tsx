import { Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink, Link } from "capsomer/react/link";
import { useRouteLoaderData } from "react-router";
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import { pageHead, siteLd } from "~/lib/site-meta";
import type { Route } from "./+types/home";
import type { loader as rootLoader } from "~/root";
import { getDataAccess } from "~/lib/data-access";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { pagePreviewContext } from "~/lib/preview-context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { MeetingBand, UpcomingBand } from "~/components/meeting-band";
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

// The old txasm.org home page's own words (live snapshot 2026-12-07), each part beside a CDC scanning electron micrograph: what the branch is, and the three
// parts of a meeting.
const MEETING_PARTS = [
  {
    name: "Research",
    line: "recent findings presented by students and faculty",
    image: "/images/mrsa-sem.webp",
    credit: "MRSA, CDC / Janice Haney Carr, public domain",
    page: "https://commons.wikimedia.org/wiki/File:Methicillin-resistant_Staphylococcus_aureus_10047.jpg",
  },
  {
    name: "Young Leaders Panel",
    line: "outreach among ASM student chapters",
    image: "/images/pseudomonas-sem.webp",
    credit: "P. aeruginosa, CDC / Janice Haney Carr, public domain",
    page: "https://commons.wikimedia.org/wiki/File:Pseudomonas_aeruginosa_SEM.jpg",
  },
  {
    name: "Education Workshop",
    line: "discussions on engaging students in microbiology",
    image: "/images/tb-sem.webp",
    credit: "M. tuberculosis, CDC / Ray Butler, Janice Carr, public domain",
    page: "https://commons.wikimedia.org/wiki/File:Mycobacterium_tuberculosis.jpg",
  },
] as const;

export default function Home({ loaderData }: Route.ComponentProps) {
  const rootData = useRouteLoaderData<typeof rootLoader>("root");
  const settings = rootData?.settings;
  const { next, latest, recent, officers } = loaderData;
  const lead = (
    <h1 className="mb-lead">
      {settings?.orgFullName ?? "Texas Branch of the American Society for Microbiology"}
    </h1>
  );

  return (
    <Stack gap={8}>
      {next ? (
        <UpcomingBand meeting={next} lead={lead} />
      ) : latest ? (
        <MeetingBand
          meeting={latest}
          lead={lead}
          actions={
            <>
              {latest.hasProgram ? (
                <ButtonLink to={`/meetings/${latest.slug}/program`} variant="primary" size="lg">
                  Program
                </ButtonLink>
              ) : null}
              {latest.abstractCount > 0 ? (
                <ButtonLink
                  to={`/meetings/${latest.slug}/abstracts`}
                  variant={latest.hasProgram ? undefined : "primary"}
                  size="lg"
                >
                  {`${latest.abstractCount} abstracts`}
                </ButtonLink>
              ) : null}
            </>
          }
        />
      ) : (
        lead
      )}

      <Stack as="section" gap={5} aria-labelledby="about-heading">
        <div className="ho-about">
          <Title as="h2" size={3} id="about-heading">
            About Texas Branch ASM
          </Title>
          <div className="ho-about-text">
            <p>
              The Texas Branch of the American Society for Microbiology promotes the science of
              microbiology across the state through meetings, discussions, and education.
            </p>
            <p>
              Founded in 1941, the Texas Branch of the American Society for Microbiology hosts two
              annual meetings. The spring meeting promotes undergraduate and graduate research and
              education. Participants include students from colleges, universities, and community
              colleges throughout the state.
            </p>
          </div>
        </div>
        <ul className="ho-parts">
          {MEETING_PARTS.map((part) => (
            <li key={part.name}>
              <figure className="ho-part-picture">
                <img src={part.image} alt="" width={960} height={720} loading="lazy" />
                <figcaption>
                  <a href={part.page}>{part.credit}</a>
                </figcaption>
              </figure>
              <strong>{part.name}</strong>
              <span>{part.line}</span>
            </li>
          ))}
        </ul>
      </Stack>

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
