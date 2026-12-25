import { and, desc, eq, getTableColumns, isNull, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { DB } from "./core";

// Site pages (schema.ts, page). The public routes read a page's published
// title, description and html. Carrel writes them through the site API, a
// machine caller with no acting user, so its writes are their own path here
// : reached only from app/lib/carrel, each write and its
// page_revision row go in one batch, and the revision names Carrel's change id.

export type Page = typeof schema.page.$inferSelect;
type PageRevision = typeof schema.pageRevision.$inferSelect;
/** A revision as the list shows it: everything but the source, which revisionSource reads one at a time. */
export type PageRevisionSummary = Omit<PageRevision, "source">;
export type PageSearch = schema.PageSearch;

export interface PublishedPage {
  title: string;
  description: string | null;
  searchFields: PageSearch | null;
  html: string;
  renderVersion: string;
}

export function createPages(db: DB) {
  return {
    async published(slug: string): Promise<PublishedPage | null> {
      const row = await db.query.page.findFirst({
        where: eq(schema.page.slug, slug),
        columns: {
          title: true,
          description: true,
          searchFields: true,
          html: true,
          renderVersion: true,
          publishedAt: true,
        },
      });
      return row?.publishedAt ? row : null;
    },

    /** The paths of the published pages marked noindex (home is "/"), which the sitemap and llms.txt leave out. */
    async noindexPaths(): Promise<Set<string>> {
      const rows = await db
        .select({
          slug: schema.page.slug,
          searchFields: schema.page.searchFields,
          publishedAt: schema.page.publishedAt,
        })
        .from(schema.page);
      return new Set(
        rows
          .filter((r) => r.publishedAt && r.searchFields?.noindex)
          .map((r) => (r.slug === "home" ? "/" : `/${r.slug}`)),
      );
    },
  };
}

export interface PageWrite {
  event: PageRevision["event"];
  changeId: string;
  /** The person behind the change, as Carrel names them; kept as the revision's author. */
  actor?: string;
  version: string;
  /** The page's working source after the write, which its revision keeps. */
  source: string;
  /** The page as the caller read it: the write lands only while it still reads so. */
  current: Pick<Page, "source" | "html" | "publishedAt">;
  /** The page row's change. */
  fields: Partial<
    Pick<
      Page,
      "source" | "title" | "description" | "searchFields" | "html" | "renderVersion" | "publishedAt"
    >
  >;
}

export function createCarrelPages(db: DB) {
  return {
    list: (): Promise<Page[]> =>
      db.select().from(schema.page).orderBy(desc(schema.page.updatedAt), schema.page.slug),

    get: async (slug: string): Promise<Page | null> =>
      (await db.query.page.findFirst({ where: eq(schema.page.slug, slug) })) ?? null,

    /** Every revision, newest first, without its source. Nothing prunes page_revision: two pages, a few kilobytes a write. */
    revisions: (slug: string): Promise<PageRevisionSummary[]> => {
      const { source: _source, ...columns } = getTableColumns(schema.pageRevision);
      return db
        .select(columns)
        .from(schema.pageRevision)
        .where(eq(schema.pageRevision.pageSlug, slug))
        .orderBy(desc(schema.pageRevision.createdAt), desc(schema.pageRevision.id));
    },

    /** The source a revision kept, however old, or null when the page has no such version. */
    revisionSource: async (slug: string, version: string): Promise<string | null> =>
      (
        await db.query.pageRevision.findFirst({
          where: and(
            eq(schema.pageRevision.pageSlug, slug),
            eq(schema.pageRevision.version, version),
          ),
          columns: { source: true },
          orderBy: desc(schema.pageRevision.id),
        })
      )?.source ?? null,

    /** The source the page's last publish put live (its newest publish revision), or null. */
    publishedSource: async (slug: string): Promise<string | null> =>
      (
        await db
          .select({ source: schema.pageRevision.source })
          .from(schema.pageRevision)
          .where(
            and(eq(schema.pageRevision.pageSlug, slug), eq(schema.pageRevision.event, "publish")),
          )
          .orderBy(desc(schema.pageRevision.createdAt), desc(schema.pageRevision.id))
          .limit(1)
      )[0]?.source ?? null,

    /**
     * The published html and share image rendered again from the live source after a library file the page shows
     * changed (render.server.ts rerenderUsing). Not a Carrel write: the sources stay, and no revision is recorded.
     * Only over the html it was rendered in place of (`was`): a publish that landed meanwhile is left as it is. Whether
     * it was written.
     */
    async rerendered(
      slug: string,
      was: string,
      fields: Pick<Page, "html" | "renderVersion" | "searchFields">,
    ): Promise<boolean> {
      const written = await db
        .update(schema.page)
        .set(fields)
        .where(and(eq(schema.page.slug, slug), eq(schema.page.html, was)))
        .returning({ slug: schema.page.slug });
      return written.length > 0;
    },

    /** The update and its audit row, together or not at all: false when the page changed since the caller read it. */
    async write(slug: string, w: PageWrite): Promise<boolean> {
      const { page, pageRevision } = schema;
      const unchanged = and(
        eq(page.slug, slug),
        eq(page.source, w.current.source),
        eq(page.html, w.current.html),
        w.current.publishedAt
          ? eq(page.publishedAt, w.current.publishedAt)
          : isNull(page.publishedAt),
      );
      const [, landed] = await db.batch([
        // The columns in the table's own order, which an insert from a select needs.
        db
          .insert(pageRevision)
          .select(
            sql`select ${crypto.randomUUID()}, ${slug}, ${w.event}, ${w.changeId}, ${w.version}, ${w.source}, ${w.actor ?? null}, ${Date.now()} from ${page} where ${unchanged}`,
          ),
        db.update(page).set(w.fields).where(unchanged).returning({ slug: page.slug }),
      ]);
      return landed.length > 0;
    },
  };
}
