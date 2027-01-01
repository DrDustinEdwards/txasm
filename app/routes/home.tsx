import { Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink } from "capsomer/react/link";
import { RichText } from "capsomer/react/trusted-html";
import { wrapRendered } from "@drdustinedwards/site-helpers/stored-render";
import { useRouteLoaderData } from "react-router";
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import {
  meetingLd,
  nextMeetingSummary,
  pageHead,
  siteLabels,
  siteLabelsOf,
  siteLd,
  siteNameOf,
} from "~/lib/site-meta";
import type { Route } from "./+types/home";
import type { loader as rootLoader } from "~/root";
import { getDataAccess } from "~/lib/data-access";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { pagePreviewContext } from "~/lib/preview-context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { MeetingBand, UpcomingBand } from "~/components/meeting-band";
import { abstractsLabel, belongsTo } from "~/lib/meeting-display";
import { publicFacts } from "~/lib/registration-info.server";
import { KeyDates } from "~/components/key-dates";
import { PAGES } from "~/lib/page-names";
import homeStyles from "~/styles/home-officers.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

export const headers = () => publicPageHeaders();

// What a visitor came for: the next meeting (or the latest, when none is open) with its dates, place and actions, then
// what the branch is. Officers, awards and contact have their own pages in the header. The stored "home" page is Carrel's: its
// body is the About text, and its title and description are for search.

export async function loader({ context }: Route.LoaderArgs) {
  const preview = context.get(pagePreviewContext);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [page, upcoming, meetings] = await Promise.all([
    preview?.slug === "home" ? preview.page : da.pages.published("home"),
    da.editions.listUpcoming(),
    da.editions.listPublic(),
  ]);
  let next = null;
  if (upcoming[0]) {
    const edition = await da.editions.get(upcoming[0].slug);
    const fees = await da.registrationCategories.listOpen(edition.id);
    next = { ...upcoming[0], ...publicFacts(edition, fees) };
  }
  const latest = meetings[0] ?? null;
  let latestHasProgram = false;
  if (latest) {
    const edition = await da.editions.get(latest.slug);
    // The Program page shows a built program, else sends the reader to the printed one; with neither, no button.
    const [built, documents] = await Promise.all([
      da.programSessions.getPublicProgram(edition.id),
      da.documents.listMeetingDocuments(),
    ]);
    latestHasProgram =
      Boolean(built && (built.days.length || built.speakers.length || built.sponsors.length)) ||
      documents.some((d) => d.category === "program" && belongsTo(d, latest));
  }
  return {
    page: page
      ? { title: page.title, description: page.description, searchFields: page.searchFields }
      : page,
    about: page ? wrapRendered(page.html, page.renderVersion) : null,
    next,
    latest: latest ? { ...latest, hasProgram: latestHasProgram } : null,
  };
}

// While a meeting is coming up, search and share cards say which, when, and where; else the stored page's own words.
export function meta({ matches, loaderData }: Route.MetaArgs) {
  const labels = siteLabels(matches);
  const next = loaderData?.next;
  const summary = next ? nextMeetingSummary(labels.full, next) : null;
  const search = loaderData?.page?.searchFields;
  const event = next ? meetingLd(labels, next, PAGES.registration.path) : null;
  return [
    ...pageHead(matches, {
      path: "/",
      name: summary?.name ?? loaderData?.page?.title ?? siteNameOf(matches),
      description:
        summary?.description ??
        (loaderData?.page?.description ||
          `The ${labels.full}: meetings, abstracts, awards, and newsletters.`),
      fullTitle: !summary,
      search: summary && search ? { ...search, searchTitle: undefined } : search,
    }),
    jsonLd(siteLd(matches)),
    ...(event ? [jsonLd(event)] : []),
  ];
}

// The three parts of a meeting, in the old txasm.org home page's own words (live snapshot 2026-12-07), each beside a CDC
// scanning electron micrograph.
// Each picture is shown about 22rem wide in the grid (app/styles/home-officers.css), the phone's width less its
// margins below that; a 480 px and a 960 px file cover one and three device pixels per CSS pixel.
const PART_SIZES = "(min-width: 48rem) 22.5rem, calc(100vw - 2rem)";
const MEETING_PARTS = [
  {
    name: "Research",
    line: "recent findings presented by students and faculty",
    image: "/images/mrsa-sem",
    credit: (
      <>
        <i>S. aureus</i> (MRSA), CDC / Janice Haney Carr, public domain
      </>
    ),
    page: "https://commons.wikimedia.org/wiki/File:Methicillin-resistant_Staphylococcus_aureus_10047.jpg",
  },
  {
    name: "Young Leaders Panel",
    line: "outreach among ASM student chapters",
    image: "/images/pseudomonas-sem",
    credit: (
      <>
        <i>P. aeruginosa</i>, CDC / Janice Haney Carr, public domain
      </>
    ),
    page: "https://commons.wikimedia.org/wiki/File:Pseudomonas_aeruginosa_SEM.jpg",
  },
  {
    name: "Education Workshop",
    line: "discussions on engaging students in microbiology",
    image: "/images/tb-sem",
    credit: (
      <>
        <i>M. tuberculosis</i>, CDC / Ray Butler, Janice Carr, public domain
      </>
    ),
    page: "https://commons.wikimedia.org/wiki/File:Mycobacterium_tuberculosis.jpg",
  },
] as const;

export default function Home({ loaderData }: Route.ComponentProps) {
  const rootData = useRouteLoaderData<typeof rootLoader>("root");
  const settings = rootData?.settings;
  const labels = siteLabelsOf(settings);
  const { next, latest } = loaderData;

  return (
    <Stack gap={8}>
      {next ? (
        <>
          <UpcomingBand meeting={next} />
          <KeyDates steps={next.keyDates} />
        </>
      ) : latest ? (
        <MeetingBand
          meeting={latest}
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
                  {abstractsLabel(latest.abstractCount)}
                </ButtonLink>
              ) : null}
            </>
          }
        />
      ) : (
        <Title as="h1" size={2}>
          {labels.full}
        </Title>
      )}

      <Stack as="section" gap={5} aria-labelledby="about-heading">
        <div className="ho-about">
          <Title as="h2" size={4} id="about-heading">
            About {labels.name}
          </Title>
          {loaderData.about ? (
            <RichText className="ho-about-text page-prose" html={loaderData.about} />
          ) : null}
        </div>
        <ul className="ho-parts">
          {MEETING_PARTS.map((part) => (
            <li key={part.name}>
              <figure className="ho-part-picture">
                <img
                  src={`${part.image}.webp`}
                  srcSet={`${part.image}-480.webp 480w, ${part.image}.webp 960w`}
                  sizes={PART_SIZES}
                  alt=""
                  width={960}
                  height={720}
                  loading="lazy"
                  decoding="async"
                />
                <figcaption>
                  <a href={part.page}>{part.credit}</a>
                </figcaption>
              </figure>
              <strong>{part.name}</strong> <span>{part.line}</span>
            </li>
          ))}
        </ul>
      </Stack>
    </Stack>
  );
}
