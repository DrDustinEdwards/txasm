import {
  SERP_TITLE,
  defineHead,
  rootLoaderData,
  serpWidth,
  shareCard,
  truncateForSerp,
} from "@drdustinedwards/site-helpers/head";
import { graph, jsonLd, thing, website } from "@drdustinedwards/site-helpers/schema";
import { errorTitle } from "capsomer/react/error-page";
import { citationTags } from "@drdustinedwards/site-helpers/scholar";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import { PARENT_ORGANIZATION, PARENT_ORGANIZATION_URL } from "./brand";
import type { PageSearch, PlatformSettings } from "./data-access";
import { CATEGORY_PATHS } from "./document-nav";
import { MEETING_ZONE, centralDay, meetingDay, splitName } from "./format";
import { dateRange, isVirtualPlace, venueLine } from "./meeting-display";

type RootData = { settings?: PlatformSettings; origin?: string };
type Matches = ReadonlyArray<{ id: string; loaderData?: unknown } | undefined>;

function titleSuffix(matches: Matches): string {
  const shortName = rootLoaderData<RootData>(matches)?.settings?.shortName ?? "";
  return shortName ? ` | ${shortName}` : "";
}

export function pageTitle(matches: Matches, pageName: string): string {
  return `${pageName}${titleSuffix(matches)}`;
}

/**
 * The production origin: canonicals, the sitemap, robots.txt, the feeds and Carrel's links name it, never the
 * request's, so a copy served on another host (a preview) is never indexed as a site of its own. Its one source is the
 * PUBLIC_ORIGIN var (cloudflare.config.ts), set by workers/app.ts and, in the browser, by root.tsx; the value here is
 * the fallback where there is no var (tests). A live binding: never copy it into a module-level constant.
 */
export let SITE_ORIGIN = "https://txasm.org";

/** The site's IndexNow key, public by the protocol's design: served as /<key>.txt and sent with each changed page. */
export const INDEXNOW_KEY = "5e48c50f124668e3b36677ac35cee9de";

export const FEED_PATH = "/rss.xml";

/** Where an email change's two links open (app/lib/auth.server.ts): under /account, so it is private. */
export const EMAIL_CONFIRM_PATH = "/account/email";

/**
 * The site's names from the platform settings (admin Settings), each falling back to the next one set so a site that
 * filled in only one still names itself: `name` is the display name (og:site_name, breadcrumbs, a sentence's "the X"),
 * `short` the wordmark, `full` the full organization name. All empty before the settings are saved.
 */
export interface SiteLabels {
  short: string;
  name: string;
  full: string;
}

export function siteLabelsOf(settings: Partial<PlatformSettings> | undefined): SiteLabels {
  const { shortName = "", orgName = "", orgFullName = "" } = settings ?? {};
  return {
    short: shortName || orgName || orgFullName,
    name: orgName || shortName || orgFullName,
    full: orgFullName || orgName || shortName,
  };
}

/** The site's names for a page's head, read from the root loader's settings. */
export function siteLabels(matches: Matches): SiteLabels {
  return siteLabelsOf(rootLoaderData<RootData>(matches)?.settings);
}

/** The Founding Year setting for a page's head; null when none is saved, and the page then states no year. */
export const foundingYearOf = (matches: Matches): number | null =>
  rootLoaderData<RootData>(matches)?.settings?.foundingYear ?? null;

/** The site's display name for a page's head. */
export const siteNameOf = (matches: Matches): string => siteLabels(matches).name;

/** The title of an error page: "Page not found | TXASM", with the same suffix as every other page (titleSuffix: the
 * settings short name), from the root loader's settings when it ran. */
export function errorPageTitle(error: unknown, settings?: Partial<PlatformSettings>): string {
  const shortName = settings?.shortName ?? "";
  return shortName ? errorTitle(error, shortName) : errorTitle(error, "").replace(/ \| $/, "");
}

const siteCard = (labels: SiteLabels) => shareCard("/og-card.png", labels.full);

/** The production host ("txasm.org"): the one name of the domain, from the one origin the canonicals use. */
export let SITE_HOST = new URL(SITE_ORIGIN).host;

export function setSiteOrigin(origin: string): void {
  SITE_ORIGIN = origin;
  SITE_HOST = new URL(origin).host;
}

/** Where the link mailed to an added address opens (app/lib/account-addresses.server.ts): under /account, so it is private. */
export const ADDRESS_CONFIRM_PATH = "/account/address";

/** Signed-in, admin and API paths: noindex and never stored. */
export const ROBOTS_DISALLOW = [
  "/admin",
  "/chair",
  "/api/",
  "/account",
  "/my/",
  "/review",
  "/submit/",
  "/abstracts/",
  "/judging",
  "/certificates/",
  "/registrations/",
  // A wildcard (one path segment, as in robots.txt and the prefetch rules): a meeting's registration and its payment
  // return. isPrivatePath reads it too.
  "/meetings/*/register",
  // A test meeting's private link: the token is in the address, so no crawler is pointed at it and no cache keeps it.
  "/test-meeting/",
  "/login",
  "/sign-in",
  "/signout",
  // Starts and ends an admin's View As (routes/view-as.ts).
  "/view-as",
];

/**
 * What /robots.txt and /ai.txt ask crawlers to leave alone. "/abstracts/" is left out: robots.txt cannot block an
 * abstract's page without blocking the old address "/abstracts/", which redirects to the public list. An abstract's page
 * asks for a sign-in and carries noindex.
 */
export const CRAWLER_DISALLOW = ROBOTS_DISALLOW.filter((path) => path !== "/abstracts/");

/** True for a path under ROBOTS_DISALLOW: those responses carry X-Robots-Tag: noindex. A `*` is one path segment. */
export function isPrivatePath(pathname: string): boolean {
  return ROBOTS_DISALLOW.some((prefix) => {
    // "*" is one path segment.
    if (prefix.includes("*")) {
      const pattern = prefix.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
      return new RegExp(`^${pattern.join("[^/]+")}(/|$)`).test(pathname);
    }
    return prefix.endsWith("/")
      ? pathname.startsWith(prefix)
      : pathname === prefix || pathname.startsWith(`${prefix}/`);
  });
}

const SECTIONS: Record<string, string> = {
  "/meetings": "Meetings",
  ...Object.fromEntries(Object.values(CATEGORY_PATHS).map((c) => [c.basePath, c.title])),
};

/**
 * A public page's head from Prelum's defineHead: the title (the settings short name as its suffix, dropped where both do
 * not fit), description (cut at a word for search, whole on the share card), canonical on SITE_ORIGIN (a trailing slash
 * dropped, except on "/"), Open Graph and Twitter with the site card, and the WebPage and BreadcrumbList graph. The card
 * is named on the origin the page was served from (the root loader's), not SITE_ORIGIN, so a preview shows its own.
 */
export function pageHead(
  matches: Matches,
  {
    name,
    search,
    noindex,
    tabTitle,
    canonicalPath,
    ...page
  }: {
    path: string;
    name: string;
    /** The <title> when it is not the name (the share card keeps the name). */
    tabTitle?: string;
    description: string;
    fullTitle?: boolean;
    pageType?: string;
    breadcrumbs?: Array<{ name: string; path: string }>;
    /** A Carrel page's search fields: searchTitle is the <title> (the share card keeps the name), image the card. */
    search?: PageSearch | null;
    /** Open Graph type; a page is a "website" unless it says otherwise. */
    type?: "article" | "website";
    /** The page asks not to be indexed (a stub with nothing of its own yet). */
    noindex?: boolean;
    /** Another page's path that is the canonical one for this content (the same work's first slot on a program). */
    canonicalPath?: string;
  },
) {
  const labels = siteLabels(matches);
  const SITE_CARD = siteCard(labels);
  const head = defineHead({
    origin: SITE_ORIGIN,
    siteName: labels.name,
    // The site's RSS feed (app/routes/rss.ts), linked from every public page so a reader finds it from any.
    feeds: [{ type: "rss", href: FEED_PATH, title: labels.name }],
    image: SITE_CARD,
    suffix: titleSuffix(matches),
    sections: SECTIONS,
  });
  const origin = rootLoaderData<RootData>(matches)?.origin ?? SITE_ORIGIN;
  const image = search?.image
    ? {
        url: `${origin}${search.image.url}`,
        width: search.image.width ?? undefined,
        height: search.image.height ?? undefined,
        alt: search.image.alt,
      }
    : { ...SITE_CARD, url: `${origin}${SITE_CARD.url}` };
  return head({
    ...page,
    title: search?.searchTitle ?? tabTitle ?? name,
    ...(search?.searchTitle || tabTitle ? { socialTitle: name } : {}),
    canonical: canonicalPath ? `${SITE_ORIGIN}${canonicalPath}` : search?.canonical,
    noindex: search?.noindex || noindex,
    image,
  });
}

/** The site, which every page's WebPage names by its @id, and the branch as an Organization (home page). */
export function siteLd(matches: Matches) {
  const labels = siteLabels(matches);
  return graph([website({ origin: SITE_ORIGIN, name: labels.name }), organizationLd(labels)]);
}

function organizationLd(labels: SiteLabels) {
  return thing("Organization", {
    name: labels.full,
    alternateName: labels.name,
    url: `${SITE_ORIGIN}/`,
    logo: `${SITE_ORIGIN}/txasm-logo.svg`,
    parentOrganization: {
      "@type": "Organization",
      name: PARENT_ORGANIZATION,
      url: PARENT_ORGANIZATION_URL,
    },
  });
}

/**
 * A meeting date as schema.org wants it. A date with no time of day is a calendar day ("2026-10-15", no zone): one stored
 * at midnight Central (what the edition form and the importer save when only the day is given). Taking its Central day keeps the last day of a meeting in its range: "Ends 16 Oct, 00:00" means the 16th. Any
 * other value is an instant.
 */
export function eventDate(value: Date | string | null): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone: MEETING_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return clock === "00:00" ? centralDay(date) : date.toISOString();
}

/** "Houston, TX" as a PostalAddress; a city with no state is the locality alone. */
function eventAddress(city: string) {
  const [, locality, region] = /^(.*?),\s*([A-Za-z]{2})$/.exec(city.trim()) ?? [];
  return locality
    ? thing("PostalAddress", {
        addressLocality: locality.trim(),
        addressRegion: region!.toUpperCase(),
        addressCountry: "US",
      })
    : thing("PostalAddress", { addressLocality: city.trim() });
}

/** What a meeting's Event is built from. */
interface MeetingFacts {
  slug?: string;
  name: string;
  meetingStartsAt: Date | string | null;
  meetingEndsAt: Date | string | null;
  venueName: string | null;
  venueAddress?: string | null;
  city: string | null;
  /** What registering costs now, while it is open (publicFacts). */
  offers?: Array<{ name: string; amountCents: number; currency: string; full: boolean }>;
}

/** The home page's title and description while a meeting is coming up, from what its row has. */
export function nextMeetingSummary(full: string, meeting: MeetingFacts) {
  const dates = dateRange(
    meeting.meetingStartsAt ? new Date(meeting.meetingStartsAt) : null,
    meeting.meetingEndsAt ? new Date(meeting.meetingEndsAt) : null,
  );
  const facts = [dates, venueLine(meeting.venueName, meeting.city)].filter(Boolean);
  return {
    // The place is left to the description: a title this long is cut in results.
    name: [meeting.name, dates].filter(Boolean).join(", "),
    description: `The ${meeting.name} of the ${full}${facts.length ? `: ${facts.join(", ")}` : ""}.`,
  };
}

/**
 * A meeting as a schema.org Event: on Registration Information (the next meeting's page), on its program page, and as
 * what an abstract is part of. Every field comes from the
 * edition; one it lacks is left out. Google reads an Event with no place or no start as broken, so a meeting with
 * neither a venue nor a city, or with no start date, has no Event at all.
 */
export function meetingLd(labels: SiteLabels, edition: MeetingFacts, path: string) {
  const startDate = eventDate(edition.meetingStartsAt);
  if (!startDate || !(edition.venueName || edition.city)) return null;
  const url = `${SITE_ORIGIN}${path}`;
  const online = isVirtualPlace(edition.city ?? edition.venueName);
  const locality = edition.city ? eventAddress(edition.city) : undefined;
  const street = edition.venueAddress?.trim();
  return thing("Event", {
    "@id": `${SITE_ORIGIN}${path}#event`,
    name: edition.name,
    description: `The ${edition.name} of the ${labels.full}${online ? ", held online" : edition.city ? `, in ${edition.city}` : ""}.`,
    url,
    image: [`${SITE_ORIGIN}/og-card.png`],
    startDate,
    endDate: eventDate(edition.meetingEndsAt) ?? undefined,
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: `https://schema.org/${online ? "Online" : "Offline"}EventAttendanceMode`,
    location: online
      ? thing("VirtualLocation", { url })
      : thing("Place", {
          name: edition.venueName ?? edition.city,
          address: street
            ? { ...(locality ?? thing("PostalAddress", {})), streetAddress: street }
            : locality,
        }),
    organizer: { "@type": "Organization", name: labels.name, url: `${SITE_ORIGIN}/` },
    offers: edition.offers?.length
      ? edition.offers.map((offer) =>
          thing("Offer", {
            name: offer.name,
            price: (offer.amountCents / 100).toFixed(2),
            priceCurrency: offer.currency.toUpperCase(),
            url,
            availability: `https://schema.org/${offer.full ? "SoldOut" : "InStock"}`,
          }),
        )
      : undefined,
  });
}

interface AbstractHeadInput {
  edition: MeetingFacts & { slug: string; year: number };
  /** The abstract whose page is canonical for this work; the abstract's own id when none comes before it. */
  canonicalId?: string;
  abstract: {
    id: string;
    title: string; // sanitized HTML
    bodyText: string | null; // sanitized HTML
    topic: string | null;
    authors: Array<{ name: string; affiliationOrdinals: number[] }>;
    affiliations: Array<{ ordinal: number; institution: string }>;
  };
}

/** The first `max` characters of `text` cut at a word, with an ellipsis when cut. */
function excerpt(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max / 2)).trimEnd()}...`;
}

/**
 * The head of one abstract's page, from the stored fields only: the description starts with the abstract's own text
 * (150 characters), the Highwire `citation_*` tags Google Scholar reads (title, one tag per author, the meeting's date,
 * the meeting as the conference), and a schema.org ScholarlyArticle with its authors, their institutions and the
 * meeting it was presented at. No PDF is named: the abstract's PDF is the meeting's whole book, in another directory,
 * and Scholar wants a file of the same directory. A page with no author carries no citation tags (Scholar would skip a
 * partial set), only the JSON-LD.
 */
export function abstractHead(
  matches: Matches,
  path: string,
  { edition, abstract, canonicalId }: AbstractHeadInput,
) {
  const labels = siteLabels(matches);
  const title = htmlToText(abstract.title);
  const text = abstract.bodyText ? htmlToText(abstract.bodyText).replace(/\s+/g, " ").trim() : "";
  const authors = abstract.authors.map((a) => a.name);
  // The same work is often shown at two meetings, and one lab's posters at a meeting often share a title's opening
  // words and an abstract's first sentence. So the title and the description carry the first author and the meeting,
  // the way a citation does: each page's own, never a copy of another's. The paper's title is cut at a word to leave
  // room for them and the site's name.
  const meeting = edition.name.replace(/ Meeting$/, "");
  const lead = authors[0] ? splitName(authors[0]).lastName || authors[0] : "";
  // The description stays near 150 characters: a first author whose whole name would crowd out the text goes by surname.
  const etAl = authors.length > 1 ? " et al." : "";
  const fullByline = authors[0] ? `${authors[0]}${etAl}` : "";
  const byline =
    150 - fullByline.length - edition.name.length - 4 >= 80
      ? fullByline
      : lead
        ? `${lead}${etAl}`
        : "";
  const meetingTag = ` (${lead ? `${lead}, ` : ""}${meeting})`;
  const room = {
    ...SERP_TITLE,
    px: SERP_TITLE.px - serpWidth(`${meetingTag}${titleSuffix(matches)}`, SERP_TITLE.font),
  };
  const pageTitle = `${truncateForSerp(title, room)}${meetingTag}`;
  const description = text
    ? `${byline ? `${byline}, ` : ""}${edition.name}: ${excerpt(text, 150 - byline.length - edition.name.length - 4)}`
    : `${authors.length ? `${authors.join(", ")}. ` : ""}Abstract from the ${edition.name} of the ${labels.name}.`;
  const url = `${SITE_ORIGIN}${path}`;
  // Scholar wants the date a work would be cited with: the meeting's first day (the Central calendar day), else its year.
  const published = meetingDay(edition.meetingStartsAt) ?? String(edition.year);
  const institutionOf = new Map(abstract.affiliations.map((a) => [a.ordinal, a.institution]));
  return [
    ...pageHead(matches, {
      path,
      type: "article",
      name: title,
      // The <title> fits a search result's width, as every page's does: Google clips a longer one anyway. The paper's
      // whole title stays in the heading, og:title, citation_title (what Google Scholar reads,
      // scholar.google.com/intl/en/scholar/inclusion.html) and the ScholarlyArticle.
      tabTitle: pageTitle,
      // The same work on the program twice (a talk and a poster) has one page for search: the first slot's.
      ...(canonicalId && canonicalId !== abstract.id
        ? { canonicalPath: `/meetings/${edition.slug}/abstracts/${canonicalId}` }
        : {}),
      description,
      breadcrumbs: [
        { name: labels.name, path: "/" },
        { name: "Meetings", path: "/meetings" },
        { name: edition.name, path: `/meetings/${edition.slug}` },
        { name: "Abstracts", path: `/meetings/${edition.slug}/abstracts` },
        { name: title, path },
      ],
    }),
    ...(authors.length
      ? [
          ...citationTags(
            { title, authors, year: edition.year, publishedDate: published },
            { abstractUrl: url },
          ),
          { name: "citation_conference_title", content: edition.name },
          { name: "citation_language", content: "en" },
        ]
      : []),
    jsonLd(
      thing("ScholarlyArticle", {
        headline: title,
        name: title,
        url,
        inLanguage: "en",
        abstract: text || undefined,
        datePublished: published,
        genre: abstract.topic ?? undefined,
        author: abstract.authors.map((a) => {
          const institutions = a.affiliationOrdinals
            .map((n) => institutionOf.get(n))
            .filter((name): name is string => Boolean(name));
          return thing("Person", {
            name: a.name,
            affiliation: institutions.map((name) => ({ "@type": "Organization", name })),
          });
        }),
        isPartOf: meetingLd(labels, edition, `/meetings/${edition.slug}`) ?? undefined,
        publisher: { "@type": "Organization", name: labels.name, url: `${SITE_ORIGIN}/` },
      }),
    ),
  ];
}

/**
 * The head of a meeting's program page. With no program yet the page only points to the archive, so it asks not to be
 * indexed and carries no Event (an Event on a program page says the page holds the program).
 */
export function programHead(
  matches: Matches,
  path: string,
  edition: MeetingFacts | undefined,
  hasProgram: boolean,
) {
  return [
    ...pageHead(matches, {
      path,
      pageType: "CollectionPage",
      noindex: !hasProgram,
      name: edition ? `${edition.name} Program` : "Program",
      description: edition
        ? `The program of the ${edition.name} of the ${siteNameOf(matches)}${edition.city ? `, ${edition.city}` : ""}.`
        : `A ${siteNameOf(matches)} meeting program.`,
    }),
    ...(() => {
      const event = edition && hasProgram ? meetingLd(siteLabels(matches), edition, path) : null;
      return event ? [jsonLd(event)] : [];
    })(),
  ];
}

/**
 * Pages taken down on purpose: each answers 410 Gone (site-runtime ./url goneResponse; routes/not-found.tsx and the
 * award route's miss), so a crawler drops it sooner than a 404 and a reader is told it is not a typo. An entry is a
 * path, a "/prefix*" or a RegExp. None yet: add a path here when a page is removed for good. A renamed award needs
 * nothing here; award_slug_redirect answers it.
 */
export const GONE: readonly (string | RegExp)[] = [];
