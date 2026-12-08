import { and, type AnyColumn, desc, eq, inArray, or, type SQL } from "drizzle-orm";
import { inList, likeContains } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import {
  ABSTRACT_FORMATS,
  ABSTRACT_LEVELS,
  type AbstractFormat,
  type AbstractLevel,
  type CodeSource,
  type EditionStatus,
  type Season,
} from "../vocab";
import { assembleBookAbstracts, inBookOrder } from "./book-model";
import { clampSearchTerm, type DB } from "./core";
import { PROGRAM_PUBLIC_STATUSES } from "./program-model";

// Public abstract archive. Read-only views over accepted abstracts of editions
// at a public stage (same rule as the public program). title and bodyText are
// stored sanitized HTML rendered verbatim; author names, institutions, and topic
// are plain text escaped at render time. number is the abstract-book numbering.

interface PublicAbstractAuthor {
  name: string; // "First Last", plain text
  affiliationOrdinals: number[];
  isPresenting: boolean;
  isCorresponding: boolean;
}

interface PublicAbstractAffiliation {
  ordinal: number;
  institution: string; // plain text
  department: string | null;
  city: string | null;
  country: string | null;
}

export interface PublicAbstractSummary {
  id: string; // the abstract's own id: the public address, which a withdrawal or a new acceptance never changes
  number: number; // 1..n in book order: shown when there is no stored code, never used to find an abstract
  code: string | null; // the book code (for example UO1), null if none stored
  codeSource: CodeSource | null; // "printed" or "generated", null when no code
  title: string; // sanitized HTML
  level: AbstractLevel | null;
  format: AbstractFormat | null;
  topic: string | null; // abstract_category name, null for untopiced (orals)
  authors: PublicAbstractAuthor[];
}

export interface PublicAbstractDetail extends PublicAbstractSummary {
  affiliations: PublicAbstractAffiliation[];
  bodyText: string | null; // sanitized HTML
}

export interface PublicEditionSummary {
  slug: string;
  name: string;
  season: Season;
  year: number;
  venueName: string | null;
  city: string | null;
  meetingStartsAt: Date | null;
  meetingEndsAt: Date | null;
}

export interface PublicAbstractListing {
  edition: PublicEditionSummary;
  abstracts: PublicAbstractSummary[];
  topics: string[]; // distinct topics present, in category order
}

export interface PublicAbstractPage {
  edition: PublicEditionSummary;
  abstract: PublicAbstractDetail;
}

export interface PublicMeeting extends PublicEditionSummary {
  status: EditionStatus;
  abstractCount: number;
}

export interface PublicAbstractSearchFilters {
  level?: AbstractLevel;
  format?: AbstractFormat;
  meeting?: string; // edition slug
}

export interface PublicAbstractSearchResult {
  editionSlug: string;
  editionName: string;
  id: string; // the abstract's own id, as in PublicAbstractSummary
  number: number; // 1..n fallback used when there is no stored code
  code: string | null; // the book code, null if none stored
  title: string; // sanitized HTML
  presentingAuthorName: string | null;
  level: AbstractLevel | null;
  format: AbstractFormat | null;
  topic: string | null;
}

// The accepted abstracts of an edition in the abstract book numbering (category
// sortOrder then name, uncategorized last, title-sorted within a group, then
// 1..n). Reads only id, category and title, never a body or an author, so
// finding one abstract's number does not load every abstract. Does not gate;
// callers check the edition stage first.
interface NumberedAbstract {
  id: string;
  number: number;
  categoryId: string | null;
}

async function numberAcceptedAbstracts(
  db: DB,
  editionId: string,
): Promise<{ numbered: NumberedAbstract[]; categoryNameById: Map<string, string> }> {
  const absRows = await db
    .select({
      id: schema.abstract.id,
      categoryId: schema.abstract.categoryId,
      title: schema.abstract.title,
    })
    .from(schema.abstract)
    .where(and(eq(schema.abstract.editionId, editionId), eq(schema.abstract.status, "accepted")));
  if (absRows.length === 0) return { numbered: [], categoryNameById: new Map() };
  const categoryRows = await db
    .select({ id: schema.abstractCategory.id, name: schema.abstractCategory.name })
    .from(schema.abstractCategory)
    .where(eq(schema.abstractCategory.editionId, editionId))
    .orderBy(schema.abstractCategory.sortOrder, schema.abstractCategory.name);
  return {
    numbered: inBookOrder(absRows, categoryRows).map((row, i) => ({
      id: row.id,
      number: i + 1,
      categoryId: row.categoryId,
    })),
    categoryNameById: new Map(categoryRows.map((c) => [c.id, c.name])),
  };
}

// Full public detail for the given numbered abstracts (all of an edition's, or
// the few a caller needs), in the order given. title and bodyText are the stored
// sanitized HTML; author and affiliation text is plain. bodyText is read only
// when withBody is set: the listing and search never show it.
async function loadAbstractDetails(
  db: DB,
  numbered: NumberedAbstract[],
  categoryNameById: Map<string, string>,
  withBody: boolean,
): Promise<PublicAbstractDetail[]> {
  if (numbered.length === 0) return [];
  const ids = numbered.map((n) => n.id);
  const [rows, parts] = await Promise.all([
    db
      .select({
        id: schema.abstract.id,
        code: schema.abstract.code,
        codeSource: schema.abstract.codeSource,
        title: schema.abstract.title,
        level: schema.abstract.level,
        format: schema.abstract.format,
        ...(withBody ? { bodyText: schema.abstract.bodyText } : {}),
      })
      .from(schema.abstract)
      .where(and(inList(schema.abstract.id, ids), eq(schema.abstract.status, "accepted"))),
    assembleBookAbstracts(db, ids),
  ]);
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const details: PublicAbstractDetail[] = [];
  for (const n of numbered) {
    const row = rowById.get(n.id);
    if (!row) continue;
    details.push({
      id: row.id,
      number: n.number,
      code: row.code,
      codeSource: row.codeSource,
      title: row.title,
      level: row.level,
      format: row.format,
      topic: n.categoryId ? (categoryNameById.get(n.categoryId) ?? null) : null,
      authors: (parts.get(row.id)?.authors ?? []).map((a) => ({
        name: `${a.firstName} ${a.lastName}`.trim(),
        affiliationOrdinals: a.affiliationOrdinals,
        isPresenting: a.isPresenting,
        isCorresponding: a.isCorresponding,
      })),
      affiliations: parts.get(row.id)?.affiliations ?? [],
      bodyText: "bodyText" in row ? (row.bodyText ?? null) : null,
    });
  }
  return details;
}

export function publicEditionSummary(ed: typeof schema.edition.$inferSelect): PublicEditionSummary {
  return {
    slug: ed.slug,
    name: ed.name,
    season: ed.season,
    year: ed.year,
    venueName: ed.venueName,
    city: ed.city,
    meetingStartsAt: ed.meetingStartsAt,
    meetingEndsAt: ed.meetingEndsAt,
  };
}

export function createPublicAbstracts(db: DB) {
  return {
    async listForEdition(slug: string): Promise<PublicAbstractListing | null> {
      const ed = await db.query.edition.findFirst({
        where: eq(schema.edition.slug, slug),
      });
      if (!ed || !PROGRAM_PUBLIC_STATUSES.includes(ed.status)) return null;
      const { numbered, categoryNameById } = await numberAcceptedAbstracts(db, ed.id);
      const items = await loadAbstractDetails(db, numbered, categoryNameById, false);
      const topics: string[] = [];
      for (const detail of items) {
        if (detail.topic && !topics.includes(detail.topic)) {
          topics.push(detail.topic);
        }
      }
      const abstracts: PublicAbstractSummary[] = items.map((detail) => ({
        id: detail.id,
        number: detail.number,
        code: detail.code,
        codeSource: detail.codeSource,
        title: detail.title,
        level: detail.level,
        format: detail.format,
        topic: detail.topic,
        authors: detail.authors,
      }));
      return { edition: publicEditionSummary(ed), abstracts, topics };
    },

    async getOne(editionSlug: string, abstractId: string): Promise<PublicAbstractPage | null> {
      const ed = await db.query.edition.findFirst({
        where: eq(schema.edition.slug, editionSlug),
      });
      if (!ed || !PROGRAM_PUBLIC_STATUSES.includes(ed.status)) return null;
      const { numbered, categoryNameById } = await numberAcceptedAbstracts(db, ed.id);
      const found = numbered.filter((n) => n.id === abstractId);
      const [detail] = await loadAbstractDetails(db, found, categoryNameById, true);
      if (!detail) return null;
      return { edition: publicEditionSummary(ed), abstract: detail };
    },

    // The public address of every accepted abstract of an edition, in book
    // order, for the sitemap. Reads no body and no author.
    async listIdsForEdition(slug: string): Promise<string[] | null> {
      const ed = await db.query.edition.findFirst({
        where: eq(schema.edition.slug, slug),
      });
      if (!ed || !PROGRAM_PUBLIC_STATUSES.includes(ed.status)) return null;
      const { numbered } = await numberAcceptedAbstracts(db, ed.id);
      return numbered.map((n) => n.id);
    },

    // Free-text search over author name, title, and topic across public-stage
    // editions, with optional level, format, and meeting filters. Every value is
    // bound as a query parameter. Matching ids are then numbered per edition so
    // each result links to its abstract page.
    async search(
      query: string,
      filters: PublicAbstractSearchFilters = {},
    ): Promise<PublicAbstractSearchResult[]> {
      const term = clampSearchTerm(query);
      const conditions = [
        eq(schema.abstract.status, "accepted"),
        inArray(schema.edition.status, [...PROGRAM_PUBLIC_STATUSES]),
      ];
      if (term) {
        // The term matches as typed: its %, _ and backslash are escaped, so a
        // search for "50%" or "E_coli" is not a wildcard.
        const contains = (column: AnyColumn): SQL => likeContains(column, term);
        conditions.push(
          or(
            contains(schema.abstract.title),
            contains(schema.abstractCategory.name),
            contains(schema.author.firstName),
            contains(schema.author.lastName),
          )!,
        );
      }
      if (filters.level && ABSTRACT_LEVELS.includes(filters.level)) {
        conditions.push(eq(schema.abstract.level, filters.level));
      }
      if (filters.format && ABSTRACT_FORMATS.includes(filters.format)) {
        conditions.push(eq(schema.abstract.format, filters.format));
      }
      if (filters.meeting) {
        conditions.push(eq(schema.edition.slug, filters.meeting));
      }

      // Distinct matching abstract ids with their edition. The author join can
      // multiply rows, so selectDistinct dedupes by the projected columns.
      const rows = await db
        .selectDistinct({
          abstractId: schema.abstract.id,
          editionId: schema.abstract.editionId,
        })
        .from(schema.abstract)
        .innerJoin(schema.edition, eq(schema.abstract.editionId, schema.edition.id))
        .leftJoin(schema.author, eq(schema.author.abstractId, schema.abstract.id))
        .leftJoin(
          schema.abstractCategory,
          eq(schema.abstract.categoryId, schema.abstractCategory.id),
        )
        .where(and(...conditions))
        // Newest meeting first, then a fixed order: without one the 500 kept are whichever rows the database met first.
        .orderBy(desc(schema.edition.year), schema.abstract.id)
        .limit(500);
      if (rows.length === 0) return [];

      // Group matched ids by edition, then number each involved edition once so a
      // result can link to its abstract page.
      const matchedByEdition = new Map<string, Set<string>>();
      for (const row of rows) {
        const set = matchedByEdition.get(row.editionId) ?? new Set<string>();
        set.add(row.abstractId);
        matchedByEdition.set(row.editionId, set);
      }
      const editionIds = [...matchedByEdition.keys()];
      const editionRows = await db
        .select({
          id: schema.edition.id,
          slug: schema.edition.slug,
          name: schema.edition.name,
          year: schema.edition.year,
          meetingStartsAt: schema.edition.meetingStartsAt,
        })
        .from(schema.edition)
        .where(inList(schema.edition.id, editionIds));
      const editionById = new Map(editionRows.map((e) => [e.id, e]));
      const startsBySlug = new Map(editionRows.map((e) => [e.slug, e.meetingStartsAt]));

      const results: PublicAbstractSearchResult[] = [];
      for (const editionId of editionIds) {
        const meta = editionById.get(editionId);
        if (!meta) continue;
        const matched = matchedByEdition.get(editionId)!;
        const { numbered, categoryNameById } = await numberAcceptedAbstracts(db, editionId);
        const items = await loadAbstractDetails(
          db,
          numbered.filter((n) => matched.has(n.id)),
          categoryNameById,
          false,
        );
        for (const detail of items) {
          const { id } = detail;
          results.push({
            editionSlug: meta.slug,
            editionName: meta.name,
            id,
            number: detail.number,
            code: detail.code,
            title: detail.title,
            presentingAuthorName:
              detail.authors.find((a) => a.isPresenting)?.name ?? detail.authors[0]?.name ?? null,
            level: detail.level,
            format: detail.format,
            topic: detail.topic,
          });
        }
      }
      // Order by meetingStartsAt descending (newest first), then by number within edition.
      return results.sort((a, b) => {
        if (a.editionSlug !== b.editionSlug) {
          const aStart = startsBySlug.get(a.editionSlug)?.getTime() ?? 0;
          const bStart = startsBySlug.get(b.editionSlug)?.getTime() ?? 0;
          return bStart - aStart;
        }
        return a.number - b.number;
      });
    },
  };
}
