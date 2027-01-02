// /sitemap.xml: the public pages, every public meeting's program and abstract listing, every accepted
// abstract, each award, and each newsletter and archive document, each with the date it last changed where the data holds
// one (da.sitemap.lastModified); an index page takes the newest of what it lists, and a page no row dates takes the day
// its text last changed (page-dates.server.ts). A page Carrel publishes lists the library pictures in its body.
import { sitemapDocument } from "@drdustinedwards/site-helpers/sitemap";
import { keysAtAddresses } from "@dustinedwards/site-runtime/image";
import { getCarrelPages } from "~/lib/data-access";
import { MEDIA_ADDRESS, mediaPath } from "~/lib/media/images";
import { pageRecordStore, TRACKED_PATHS } from "~/lib/page-dates.server";
import { getDataAccess } from "~/lib/data-access";
import { categoryPath } from "~/lib/document-nav";
import { meetingPages } from "~/lib/meeting-pages";
import { documentOnlyMeetings } from "~/lib/meeting-display";
import { SITE_ORIGIN } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";
import type { Route } from "./+types/sitemap";

const newest = (dates: Array<Date | null | undefined>) =>
  dates.reduce<Date | undefined>((a, b) => (b && (!a || b > a) ? b : a), undefined);

export async function loader({ context, request }: Route.LoaderArgs) {
  const env = context.get(cloudflareContext).env;
  const da = getDataAccess(env);
  const [
    noindex,
    meetings,
    upcoming,
    withProgram,
    awards,
    changed,
    tracked,
    meetingDocs,
    stored,
    ...documents
  ] = await Promise.all([
    da.pages.noindexPaths(),
    da.editions.listPublic(),
    da.editions.listUpcoming(),
    da.programSessions.listSlugsWithProgram(),
    da.awards.listAll(),
    da.sitemap.lastModified(),
    pageRecordStore(env).load(),
    da.documents.listMeetingDocuments(),
    getCarrelPages(env).list(),
    ...(["newsletter", "abstract_book", "program", "other"] as const).map(async (category) => {
      const basePath = categoryPath(category)?.basePath;
      const docs = (await da.documents.listByCategory(category)).map((d) => ({
        path: `${basePath}/${d.slug}`,
        lastmod: d.updatedAt,
      }));
      return { basePath, docs };
    }),
  ]);
  const abstractPages = await Promise.all(
    meetings.map(
      async ({ slug }) =>
        (await da.publicAbstracts.listIdsForEdition(slug))?.map((id) => ({
          path: `/meetings/${slug}/abstracts/${id}`,
          lastmod: changed.edition.get(slug),
        })) ?? [],
    ),
  );
  const listed: Record<string, Date | undefined> = {
    "/meetings": newest([...changed.edition.values()]),
    "/abstracts": newest([...changed.edition.values()]),
    "/awards": newest([...changed.award.values()]),
    "/awardees": newest([...changed.award.values()]),
    "/branch-officers": changed.officers,
    ...Object.fromEntries(documents.map((c) => [c.basePath, newest(c.docs.map((d) => d.lastmod))])),
  };
  const images = new Map(
    stored
      .filter((p) => p.publishedAt)
      .map((p) => [
        p.slug === "home" ? "/" : `/${p.slug}`,
        [...keysAtAddresses(p.html, MEDIA_ADDRESS)].map((key) => `${SITE_ORIGIN}${mediaPath(key)}`),
      ]),
  );
  const pages = [
    ...TRACKED_PATHS.filter((path) => !noindex.has(path)).map((path) => ({
      path,
      lastmod:
        changed.page.get(path) ??
        listed[path] ??
        (tracked?.[path] ? new Date(tracked[path].lastmod) : undefined),
    })),
    ...meetings.flatMap((m) => {
      const lastmod = changed.edition.get(m.slug);
      return (
        meetingPages(m, withProgram, upcoming[0]?.slug)
          // Registration is listed once, with the tracked pages.
          .filter(({ path }) => path !== PAGES.registration.path)
          .map(({ path }) => ({ path, lastmod }))
      );
    }),
    // A meeting known only from its printed program or abstract book has a page too (meeting-archive.server.ts).
    ...documentOnlyMeetings(meetingDocs).map((m) => ({
      path: `/meetings/${m.slug}`,
      // When its printed program or abstract book last changed: the page is made from them.
      lastmod: newest(
        meetingDocs
          .filter((d) => d.editionSlug === null && d.year === m.year && d.season === m.season)
          .map((d) => d.updatedAt),
      ),
    })),
    ...abstractPages.flat(),
    ...awards.map((a) => ({ path: `/awards/${a.slug}`, lastmod: changed.award.get(a.id) })),
    ...documents.flatMap((c) => c.docs),
  ];
  const body = sitemapDocument(
    pages.map(({ path, lastmod }) => ({
      loc: `${SITE_ORIGIN}${path}`,
      lastmod,
      images: images.get(path),
    })),
  );
  // An ETag from the text, so a crawler that asks again gets a 304 when nothing changed.
  const etag = `"${await sha256Hex(body)}"`;
  const headers = {
    "Content-Type": "application/xml; charset=utf-8",
    "Cache-Control": "public, max-age=3600",
    ETag: etag,
  };
  if (request.headers.get("If-None-Match") === etag)
    return new Response(null, { status: 304, headers });
  return new Response(body, { headers });
}
