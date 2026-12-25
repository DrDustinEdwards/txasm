// The site's side of Carrel's contract (@dustinedwards/site-api): an adapter over the site pages in D1, reached only
// through the data-access layer's Carrel path (getCarrelPages), which writes each change with its audit row.
//
// Only pages the site has a route for exist (seeded by migration 0019): Carrel cannot create, rename, trash or delete
// one (a deleted page could never come back), so the package answers those routes 501. An unpublished page keeps its
// working source; its route answers 404, or on home the built-in About text.
//
// Carrel holds an update scheduled on a page and publishes it at its time, so the site stores nothing waiting.
//
// A content id is the page's slug. A version hashes the working source and published html.
//
// Prelum renders (assertSafe on) on publish and preview only; routes show the stored html. A page's pictures
// come only from the media library (media-adapter.server.ts), so a page never hotlinks a picture the library cannot
// account for.
import {
  contentVersion,
  orderAndPage,
  previewDocument,
  RefusedError,
  VersionConflictError,
  type ContentAdapter,
  type ContentSummary,
  type SiteAdapter,
  type WriteResult,
} from "@dustinedwards/site-api";
import { readKey, splitSource } from "@drdustinedwards/site-helpers/frontmatter";
import { SEARCH_FIELDS } from "@dustinedwards/site-api/frontmatter";
import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { notFoundReport } from "@dustinedwards/site-runtime/not-found";
import {
  getCarrelMedia,
  getCarrelPages,
  type Page,
  type PageSearch,
  type PageWrite,
  type PublishedPage,
} from "../data-access";
import { MEDIA_ADDRESS } from "../media/images";
import { SITE_ORIGIN } from "../site-meta";
import { publicOrigin } from "@dustinedwards/site-runtime/http";
import { keyOfAddress } from "@dustinedwards/site-runtime/image";
import { createCarrelMediaAdapter } from "./media-adapter.server";
import { renderBody, versionedPath } from "./render.server";
import { parseSource, type PageSource } from "./source";
import { isHttpUrl } from "@dustinedwards/site-runtime/url";
import { documentAttrs } from "capsomer/behavior/document";

const KIND = "page";
/** The author of a revision that names nobody. */
const FALLBACK_AUTHOR = "Carrel";

/**
 * The site's own render of one page route (workers/app.ts), with `preview` in place of the published row: the page as
 * a reader would see it, in the site layout, with nothing stored or cached.
 */
export type RenderPage = (
  path: string,
  preview: { slug: string; page: PublishedPage },
) => Promise<Response>;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

// An unpublished page keeps its source and html, so the version also carries that it is down; a live page's
// version is what it always was.
const versionOf = (p: Pick<Page, "source" | "html" | "publishedAt">): Promise<string> =>
  contentVersion([p.source, p.html, ...(p.publishedAt ? [] : ["down"])]);

const pathOf = (slug: string) => (slug === "home" ? "/" : `/${slug}`);

function summaryOf(p: Page): ContentSummary {
  return {
    id: p.slug,
    kind: KIND,
    title: p.title,
    status: p.publishedAt ? "published" : "draft",
    path: p.publishedAt ? pathOf(p.slug) : null,
    publishedAt: iso(p.publishedAt),
    updatedAt: iso(p.updatedAt),
  };
}

const ORDER = {
  updated: (p: Page) => p.updatedAt.getTime(),
  published: (p: Page) => p.publishedAt?.getTime() ?? 0,
  title: (p: Page) => p.title,
};

const REVISION_MESSAGES: Record<PageWrite["event"], string> = {
  save: "Saved",
  publish: "Published",
  unpublish: "Unpublished",
};

function parse(source: string): PageSource {
  try {
    return parseSource(source);
  } catch (err) {
    throw new RefusedError(err instanceof Error ? err.message : "The source could not be read.");
  }
}

/** The search fields as the routes read them: a share image must be a library file, sized from the library's index. */
async function searchFieldsFor(env: Env, search: PageSource["search"]): Promise<PageSearch | null> {
  const out: PageSearch = {};
  if (search.searchTitle.trim()) out.searchTitle = search.searchTitle.trim();
  if (search.image.trim()) {
    const key = keyOfAddress(search.image, MEDIA_ADDRESS);
    const [row] = key ? await getCarrelMedia(env).many([key]) : [];
    if (!row)
      throw new RefusedError(
        `${search.image} is not in the media library. A share image is a library picture: upload it in Carrel first.`,
      );
    out.image = {
      url: versionedPath(row),
      width: row.width,
      height: row.height,
      ...(search.imageAlt.trim() ? { alt: search.imageAlt.trim() } : {}),
    };
  }
  if (search.canonical.trim()) {
    if (!isHttpUrl(search.canonical.trim()))
      throw new RefusedError("canonical must be an absolute http(s) address.");
    out.canonical = search.canonical.trim();
  }
  if (search.noindex) out.noindex = true;
  return Object.keys(out).length > 0 ? out : null;
}

export function createCarrelAdapter(
  env: Env,
  options: {
    renderVersion?: string;
    stylesheets?: string[];
    renderPage?: RenderPage;
    /** The site's display name for Carrel, from the platform settings. */
    siteName?: string;
  } = {},
): SiteAdapter {
  const pages = getCarrelPages(env);
  const origin = () => publicOrigin(env, SITE_ORIGIN);

  type Change = Pick<PageWrite, "fields">;
  type Meta = { changeId: string; expectedVersion: string | null; actor?: { name: string } };

  async function write(
    slug: string,
    event: PageWrite["event"],
    { changeId, expectedVersion, actor }: Meta,
    build: (current: Page) => Promise<Change>,
  ): Promise<WriteResult> {
    const current = await pages.get(slug);
    const now = current ? await versionOf(current) : null;
    if (now !== expectedVersion) throw new VersionConflictError(now);
    if (!current)
      throw new RefusedError("txasm has no route for a new page; Carrel edits the pages it lists.");
    const change = await build(current);
    const next = { ...current, ...change.fields };
    const version = await versionOf(next);
    const landed = await pages.write(slug, {
      event,
      current,
      changeId,
      actor: actor?.name,
      version,
      source: next.source,
      ...change,
    });
    if (!landed) {
      const latest = await pages.get(slug);
      throw new VersionConflictError(latest ? await versionOf(latest) : null);
    }
    return {
      id: slug,
      version,
      status: summaryOf(next).status,
      changeId,
    };
  }

  async function publishFields(
    source: string,
    publishedAt: Date,
  ): Promise<NonNullable<PageWrite["fields"]>> {
    const parsed = parse(source);
    return {
      source,
      title: parsed.title,
      description: parsed.description,
      searchFields: await searchFieldsFor(env, parsed.search),
      ...(await renderBody(env, parsed.body)),
      publishedAt,
    };
  }

  const content: ContentAdapter = {
    // kind is always "page"; published compares publishedAt. A page has no tags and no authors.
    filters: ["kind", "published"],
    publishedAtSettable: true,
    searchFields: SEARCH_FIELDS,

    async list(query) {
      const needle = query.q?.toLowerCase();
      // A bound that is not a date is no bound, not a filter that hides every page.
      const bound = (value: string | undefined) => {
        const at = value ? Date.parse(value) : Number.NaN;
        return Number.isNaN(at) ? null : at;
      };
      const after = bound(query.publishedAfter);
      const before = bound(query.publishedBefore);
      const published = (p: Page) => p.publishedAt?.getTime() ?? null;
      const rows = (await pages.list()).filter((p) => {
        const at = published(p);
        return (
          (!query.status || summaryOf(p).status === query.status) &&
          (!query.kind || query.kind === KIND) &&
          (after === null || (at !== null && at >= after)) &&
          (before === null || (at !== null && at <= before)) &&
          (!needle || [p.title, p.source].some((t) => t.toLowerCase().includes(needle)))
        );
      });
      const { page, ...rest } = orderAndPage(rows, query, ORDER);
      const items = await Promise.all(
        page.map(async (p) => ({ ...summaryOf(p), version: await versionOf(p) })),
      );
      return { items, ...rest };
    },

    async get(id) {
      const p = await pages.get(id);
      if (!p) return null;
      return {
        ...summaryOf(p),
        format: "markdown" as const,
        source: p.source,
        version: await versionOf(p),
      };
    },

    // A draft changes only the working source; the route keeps showing the published page.
    saveDraft: (id, input) =>
      write(id, "save", input, async () => {
        parse(input.source);
        return { fields: { source: input.source } };
      }),

    publish: (id, input) =>
      write(id, "publish", input, async (current) => {
        const publishedAt = input.publishedAt ? new Date(input.publishedAt) : new Date();
        // An unreadable date would be stored as an invalid time and break the page's listing.
        if (Number.isNaN(publishedAt.getTime())) {
          throw new RefusedError("publishedAt is not a date and time.");
        }
        return { fields: await publishFields(input.source ?? current.source, publishedAt) };
      }),

    // The page goes back to a draft: its source stays, and the route stops showing it.
    unpublish: (id, input) =>
      write(id, "unpublish", input, async () => ({ fields: { publishedAt: null } })),

    async revisions(id) {
      const page = await pages.get(id);
      if (!page) return null;
      const kept = (await pages.revisions(id)).map((r) => ({
        version: r.version,
        at: r.createdAt.toISOString(),
        // The person Carrel named for the change; a revision from before that has none.
        author: r.actor ?? FALLBACK_AUTHOR,
        message: `${REVISION_MESSAGES[r.event]} (${r.changeId})`,
      }));
      // The page as it stands is always the newest revision. A page nobody has saved through Carrel yet has no
      // revision rows.
      const current = await versionOf(page);
      if (kept[0]?.version === current) return kept;
      return [
        {
          version: current,
          at: page.updatedAt.toISOString(),
          author: FALLBACK_AUTHOR,
          message: "Current",
        },
        ...kept,
      ];
    },

    async revisionSource(id, version) {
      const p = await pages.get(id);
      if (!p) return null;
      if ((await versionOf(p)) === version) return p.source;
      return pages.revisionSource(id, version);
    },
  };

  return {
    // Read when Carrel asks, so a request to any other route never depends on it.
    site: {
      id: "txasm",
      name: options.siteName ?? "",
      get origin() {
        return origin();
      },
    },

    content,
    // The Prelum render a publish stores (each row keeps its own in render_version), named in meta for Carrel's
    // requests; handler.server.ts loads it with the renderer.
    ...(options.renderVersion ? { renderVersion: options.renderVersion } : {}),

    // A page's preview is its own route in the site layout (header, navigation, footer), rendered in-process by
    // renderPage with the source in place of the published row, and marked noindex. Without a page to put it in (no
    // id, or no renderPage, as in the tests), the body alone in the site's stylesheet. A source with no title still
    // previews (site-api's conformance asks it to); a save still refuses it.
    preview: {
      async render({ id, source }) {
        const { front, body } = splitSource(source);
        const { html, renderVersion } = await renderBody(env, body);
        const title = readKey(front, "title").trim();
        if (id && options.renderPage && (await pages.get(id))) {
          const description = readKey(front, "description").trim() || null;
          const page: PublishedPage = {
            title: title || "Untitled",
            description,
            searchFields: { noindex: true },
            html,
            renderVersion,
          };
          const response = await options.renderPage(pathOf(id), {
            slug: id,
            page,
          });
          if (!response.ok) {
            throw new RefusedError(
              `The page did not render: its route answered ${response.status}.`,
            );
          }
          return response.text();
        }
        return previewDocument({
          title: title || "Preview",
          body: `<main>${title ? `<h1>${escapeHtml(title)}</h1>` : ""}<div class="page-prose">${html}</div></main>`,
          stylesheets: options.stylesheets ?? [],
          origin: origin(),
          attributes: documentAttrs({
            family: "navy",
            site: "txasm",
            theme: "light",
          }),
        });
      },
    },

    media: createCarrelMediaAdapter(env),
    // The 404s workers/app.ts counts, for Carrel's report.
    insight: { notFound: (query) => notFoundReport(env.DB, query) },
  };
}
