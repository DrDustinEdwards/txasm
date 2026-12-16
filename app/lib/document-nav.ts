import { seriesPlace } from "capsomer/behavior/series-nav";
import { SEASON_LABELS, type Season } from "./vocab";
import { type DocumentCategory } from "./document-vocab";
import type { getDataAccess } from "./data-access";

// Public URL structure for the document archive, kept in one place so the index
// and per-document pages agree. Newsletters keep the live path; abstract books
// and programs live under /archive. This is route structure, not identity.
export const CATEGORY_PATHS: Partial<
  Record<DocumentCategory, { basePath: string; title: string }>
> = {
  newsletter: { basePath: "/newsletters", title: "Newsletters" },
  abstract_book: { basePath: "/archive/abstract-books", title: "Abstract Books" },
  program: { basePath: "/archive/programs", title: "Programs" },
  // The branch's written histories and letterheads: the documents of category "other" (the only public documents that are not a series).
  other: { basePath: "/archives", title: "Archives" },
};

// Map an /archive URL segment to its document category. Newsletters have their
// own top-level route, so they are not part of the generic archive.
const ARCHIVE_SEGMENTS: Record<string, DocumentCategory> = {
  "abstract-books": "abstract_book",
  programs: "program",
};

// Lookups that ignore what every object inherits ("constructor", "__proto__", "toString"), so a made-up URL segment
// is a miss, never a function.
export function archiveCategory(segment: string): DocumentCategory | undefined {
  return Object.hasOwn(ARCHIVE_SEGMENTS, segment) ? ARCHIVE_SEGMENTS[segment] : undefined;
}

export function categoryPath(category: string) {
  return Object.hasOwn(CATEGORY_PATHS, category)
    ? CATEGORY_PATHS[category as DocumentCategory]
    : undefined;
}

export interface ArchiveDoc {
  slug: string;
  title: string;
  season: Season | null;
  year: number | null;
  editor: string | null;
}

export function documentSubtitle(doc: ArchiveDoc): string {
  const season = doc.season ? SEASON_LABELS[doc.season] : "";
  const when = [season, doc.year ? String(doc.year) : ""].filter(Boolean).join(" ");
  const parts: string[] = [];
  if (when) parts.push(when);
  if (doc.editor) parts.push(`Editor: ${doc.editor}`);
  return parts.join(" · ");
}

type Documents = ReturnType<typeof getDataAccess>["documents"];

// One archived document's page: the document, where its series lives, and its neighbors in that series.
// A slug from another category, or a category with no public series, is a 404.
export async function loadArchiveDocument(
  documents: Documents,
  category: DocumentCategory,
  slug: string,
  inSeries: (slug: string) => boolean = () => true,
) {
  const doc = await documents.getBySlug(slug);
  const series = categoryPath(category);
  if (!doc || doc.category !== category || !series) {
    throw new Response("Document not found.", { status: 404 });
  }
  const list = (await documents.listByCategory(category)).filter((d) => inSeries(d.slug));
  const { basePath, title: backTitle } = series;
  const { previous, next } = seriesPlace(list, doc.slug, (d) => d.slug);
  const link = (d: { slug: string; title: string } | undefined) =>
    d ? { title: d.title, href: `${basePath}/${d.slug}` } : null;
  const { title, season, year, editor } = doc;
  return {
    // Where the file is kept, for its size; the page's loader reads it and does not send it on.
    file: doc.r2Key ? { generated: doc.source === "generated", key: doc.r2Key } : null,
    doc: { slug: doc.slug, title, season, year, editor },
    basePath,
    backTitle,
    prev: link(previous),
    next: link(next),
  };
}
