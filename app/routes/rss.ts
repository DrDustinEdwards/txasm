// /rss.xml from Prelum's rssDocument: the newest newsletters, abstract books and programs, newest first by the date of
// their meeting where it is on file, each linking to its page. The public layout links it as the site's feed.
import { rssDocument } from "@drdustinedwards/site-helpers/feeds";
import { getDataAccess } from "~/lib/data-access";
import { categoryPath, documentSubtitle } from "~/lib/document-nav";
import { FEED_PATH, SITE_ORIGIN } from "~/lib/site-meta";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/rss";

const FEED_CATEGORIES = ["newsletter", "abstract_book", "program"] as const;
// A share of each category, so the newest abstract books (all added in one import) do not push every newsletter and
// program out of the feed.
const ITEMS_PER_CATEGORY = 7;

export async function loader({ context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [settings, ...perCategory] = await Promise.all([
    da.settings.get(),
    ...FEED_CATEGORIES.map((category) => da.documents.listRecent([category], ITEMS_PER_CATEGORY)),
  ]);
  const rows = perCategory
    .flat()
    .sort(
      (a, b) =>
        b.publishedAt.getTime() - a.publishedAt.getTime() ||
        (b.year ?? 0) - (a.year ?? 0) ||
        a.slug.localeCompare(b.slug),
    );
  const posts = rows.map((doc) => {
    const section = categoryPath(doc.category);
    const subtitle = documentSubtitle(doc);
    return {
      // The full path, so one feed links each category's own page (itemPath is empty below).
      slug: `${section?.basePath.slice(1)}/${doc.slug}`,
      title: doc.title,
      html: null,
      description: [section?.title, subtitle].filter(Boolean).join(": ") || null,
      publishAt: doc.publishedAt,
      tags: section ? [section.title] : [],
    };
  });
  const body = rssDocument({
    title: settings.orgName || "Texas Branch of the American Society for Microbiology",
    link: `${SITE_ORIGIN}/`,
    description:
      "New newsletters, abstract books and programs from the Texas Branch of the American Society for Microbiology.",
    selfUrl: `${SITE_ORIGIN}${FEED_PATH}`,
    posts,
    origin: SITE_ORIGIN,
    itemPath: "",
    lastBuildDate: rows[0]?.publishedAt,
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
