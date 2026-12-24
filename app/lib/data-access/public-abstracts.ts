import { and, eq, type SQL, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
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
import { groupByTopic } from "../meeting-display";
import type { DB } from "./core";
import { abstractsArePublic, abstractsPublicSql } from "./program-model";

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
  venueAddress: string | null;
  city: string | null;
  meetingStartsAt: Date | null;
  meetingEndsAt: Date | null;
  /** The meeting page's note on its abstracts list, such as what its printed book left out. */
  listNote: string | null;
}

export interface PublicAbstractListing {
  edition: PublicEditionSummary;
  abstracts: PublicAbstractSummary[];
  topics: string[]; // distinct topics present, in category order
}

/** The abstract before or after one, as its page links to it. */
export interface PublicAbstractNeighbor {
  id: string;
  title: string;
  code: string;
}

export interface PublicAbstractPage {
  edition: PublicEditionSummary;
  abstract: PublicAbstractDetail;
  /**
   * The same work's other places on this meeting's program: a talk and a poster, or two categories, each with its own
   * number. Each is an abstract of its own (the program keeps every slot), and they share one public page: the first in
   * book order is the canonical one.
   */
  alsoPresented: Array<
    Pick<PublicAbstractSummary, "id" | "number" | "code" | "level" | "format" | "topic">
  >;
  /** The id of the abstract whose page is the canonical one for this work: its own, unless a twin comes first. */
  canonicalId: string;
  /** The abstracts before and after it, in the order the meeting's abstracts page lists them (by topic). */
  prev: PublicAbstractNeighbor | null;
  next: PublicAbstractNeighbor | null;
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

/** @public Named by the meetings loader's inferred return type. */
export interface PublicAbstractSearchResult {
  editionSlug: string;
  editionName: string;
  id: string; // the abstract's own id, as in PublicAbstractSummary
  number: number | null; // 1..n book number, read only for an abstract with no stored code (its label then)
  code: string | null; // the book code, null if none stored
  title: string; // sanitized HTML
  presentingAuthorName: string | null;
  level: AbstractLevel | null;
  format: AbstractFormat | null;
  topic: string | null;
}

export interface PublicAbstractSearchPage {
  results: PublicAbstractSearchResult[];
  total: number; // all matches, not just this page
  page: number; // 1-based
  pageSize: number;
}

interface SearchRow {
  id: string;
  edition_id: string;
  edition_slug: string;
  edition_name: string;
  code: string | null;
  title: string;
  level: AbstractLevel | null;
  format: AbstractFormat | null;
  topic: string | null;
  presenting_author: string | null;
}

const SEARCH_PAGE_SIZE = 50;
const MAX_SEARCH_PAGE = 400;
const MAX_SEARCH_WORDS = 8;
const MAX_WORD_LENGTH = 40;

// The FTS5 MATCH expression for what a visitor typed: each word (letters, digits and marks of any script) quoted, as a
// prefix, all required. Quoting means no FTS5 operator or column filter in the text is ever read as one. "" is no text
// at all (no MATCH); null is text without a single word, which matches nothing.
// A hyphenated word and its closed form find each other ("non-tuberculous", "nontuberculous"). The index splits at a
// hyphen, so a hyphenated query also asks for the joined word, and a long closed word also asks for itself split in two
// adjacent words anywhere a prefix of two or more letters could end.
const COMPOUND = /[\p{L}\p{N}\p{M}]+(?:[-\u2010\u2011\u2013][\p{L}\p{N}\p{M}]+)*/gu;
const MIN_SPLIT_WORD = 8;
const MIN_HEAD = 2;
const MIN_TAIL = 4;

const prefix = (text: string) => `"${text}"*`;

function wordMatch(compound: string): string {
  const parts = compound.split(/[-\u2010\u2011\u2013]/).map((p) => p.slice(0, MAX_WORD_LENGTH));
  const forms = [prefix(parts.join(" "))];
  const [word = ""] = parts;
  if (parts.length > 1) forms.push(prefix(parts.join("")));
  else if (word.length >= MIN_SPLIT_WORD) {
    for (let at = MIN_HEAD; at <= word.length - MIN_TAIL; at++) {
      forms.push(prefix(`${word.slice(0, at)} ${word.slice(at)}`));
    }
  }
  return forms.length === 1 ? forms[0]! : `(${forms.join(" OR ")})`;
}

function searchMatch(query: string): string | null {
  if (!query.trim()) return "";
  const words = query.match(COMPOUND);
  if (!words) return null;
  return words.slice(0, MAX_SEARCH_WORDS).map(wordMatch).join(" AND ");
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
  /** The work's key (workKey): two accepted abstracts of one meeting with the same one are one work. */
  work: string;
}

/**
 * One work's key: its title and the opening of its text, folded so the same work entered twice compares equal
 * (tags and spacing dropped, case ignored) and two works that only share a title do not.
 */
function workKey(title: string, bodyStart: string | null): string {
  const fold = (text: string) =>
    text
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  return `${fold(title)}\u0000${fold(bodyStart ?? "")}`;
}

/** The abstracts that repeat an earlier one's work in book order: the ones whose page is not the canonical one. */
function repeatedWorks(numbered: NumberedAbstract[]): Set<string> {
  const seen = new Set<string>();
  const repeats = new Set<string>();
  for (const n of numbered) {
    if (seen.has(n.work)) repeats.add(n.id);
    seen.add(n.work);
  }
  return repeats;
}

async function numberAcceptedAbstracts(
  db: DB,
  editionId: string,
): Promise<{ numbered: NumberedAbstract[]; categoryNameById: Map<string, string> }> {
  // The abstracts and the meeting's categories side by side rather than one trip after another.
  const [absRows, categoryRows] = await Promise.all([
    db
      .select({
        id: schema.abstract.id,
        categoryId: schema.abstract.categoryId,
        title: schema.abstract.title,
        // The text's opening tells one work entered twice from two works that share a generic title, without reading
        // every body of the meeting.
        bodyStart: sql<string | null>`substr(${schema.abstract.bodyText}, 1, 300)`,
      })
      .from(schema.abstract)
      .where(and(eq(schema.abstract.editionId, editionId), eq(schema.abstract.status, "accepted"))),
    db
      .select({ id: schema.abstractCategory.id, name: schema.abstractCategory.name })
      .from(schema.abstractCategory)
      .where(eq(schema.abstractCategory.editionId, editionId))
      .orderBy(schema.abstractCategory.sortOrder, schema.abstractCategory.name),
  ]);
  if (absRows.length === 0) return { numbered: [], categoryNameById: new Map() };
  return {
    numbered: inBookOrder(absRows, categoryRows).map((row, i) => ({
      id: row.id,
      number: i + 1,
      categoryId: row.categoryId,
      work: workKey(row.title, row.bodyStart),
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
    venueAddress: ed.venueAddress,
    city: ed.city,
    meetingStartsAt: ed.meetingStartsAt,
    meetingEndsAt: ed.meetingEndsAt,
    listNote: ed.listNote,
  };
}

export function createPublicAbstracts(db: DB) {
  return {
    async listForEdition(slug: string): Promise<PublicAbstractListing | null> {
      const ed = await db.query.edition.findFirst({
        where: eq(schema.edition.slug, slug),
      });
      if (!ed || !abstractsArePublic(ed)) return null;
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
      if (!ed || !abstractsArePublic(ed)) return null;
      const { numbered, categoryNameById } = await numberAcceptedAbstracts(db, ed.id);
      // The page's order: the listing's, grouped by topic as the abstracts page groups it. Only ids and numbers are read
      // for the whole meeting; the two neighbors' titles are read alone.
      const ordered = groupByTopic(
        numbered.map((n) => ({
          ...n,
          topic: n.categoryId ? (categoryNameById.get(n.categoryId) ?? null) : null,
        })),
      ).flatMap((g) => g.abstracts);
      const at = ordered.findIndex((n) => n.id === abstractId);
      if (at < 0) return null;
      const around = [ordered[at - 1], ordered[at + 1]].filter((n) => n !== undefined);
      const self = ordered[at]!;
      // The same work's other slots, in book order, so the first of all of them is the canonical page.
      const twins = numbered.filter((n) => n.work === self.work && n.id !== self.id);
      const firstOfWork = numbered.find((n) => n.work === self.work)!;
      const [[detail, ...twinDetails], neighbors] = await Promise.all([
        loadAbstractDetails(db, [self, ...twins], categoryNameById, true),
        around.length
          ? db
              .select({
                id: schema.abstract.id,
                title: schema.abstract.title,
                code: schema.abstract.code,
              })
              .from(schema.abstract)
              .where(
                inList(
                  schema.abstract.id,
                  around.map((n) => n.id),
                ),
              )
          : [],
      ]);
      if (!detail) return null;
      const neighbor = (n: NumberedAbstract | undefined): PublicAbstractNeighbor | null => {
        const row = n ? neighbors.find((r) => r.id === n.id) : undefined;
        return n && row
          ? { id: row.id, title: row.title, code: row.code ?? String(n.number) }
          : null;
      };
      return {
        edition: publicEditionSummary(ed),
        abstract: detail,
        alsoPresented: twinDetails
          .filter((t) => t !== undefined)
          .map(({ id, number, code, level, format, topic }) => ({
            id,
            number,
            code,
            level,
            format,
            topic,
          })),
        canonicalId: firstOfWork.id,
        prev: neighbor(ordered[at - 1]),
        next: neighbor(ordered[at + 1]),
      };
    },

    // The public address of every accepted abstract of an edition, in book
    // order, for the sitemap. Reads no body and no author.
    async listIdsForEdition(slug: string): Promise<string[] | null> {
      const ed = await db.query.edition.findFirst({
        where: eq(schema.edition.slug, slug),
      });
      if (!ed || !abstractsArePublic(ed)) return null;
      const { numbered } = await numberAcceptedAbstracts(db, ed.id);
      // A work on the program twice has one page: the sitemap lists only the canonical one.
      const repeats = repeatedWorks(numbered);
      return numbered.filter((n) => !repeats.has(n.id)).map((n) => n.id);
    },

    // Free-text search over title, abstract text, authors, institutions and topic of the accepted abstracts of
    // public-stage editions, with optional level, format and meeting filters, one page at a time. The text is matched
    // in abstract_fts, an FTS5 index over a plain-text copy of each abstract (migration 0057), so every word of the
    // query must appear somewhere in the abstract in any order, a full name finds its author, accents and case are
    // folded, and the stored markup is not searched. Every value is bound as a query parameter. Best match first, then
    // newest meeting; with no text, newest meeting first.
    async search(
      query: string,
      filters: PublicAbstractSearchFilters = {},
      page = 1,
    ): Promise<PublicAbstractSearchPage> {
      const match = searchMatch(query);
      const pageNumber = Number.isInteger(page) && page >= 1 ? Math.min(page, MAX_SEARCH_PAGE) : 1;
      const empty = { results: [], total: 0, page: pageNumber, pageSize: SEARCH_PAGE_SIZE };
      // Text that holds no word (only symbols) matches nothing.
      if (match === null) return empty;

      const where: SQL[] = [sql`a.status = 'accepted'`, sql`e.is_test = 0`, abstractsPublicSql()];
      if (match) where.push(sql`abstract_fts MATCH ${match}`);
      if (filters.level && ABSTRACT_LEVELS.includes(filters.level)) {
        where.push(sql`a.level = ${filters.level}`);
      }
      if (filters.format && ABSTRACT_FORMATS.includes(filters.format)) {
        where.push(sql`a.format = ${filters.format}`);
      }
      if (filters.meeting) where.push(sql`e.slug = ${filters.meeting}`);

      const from = sql`FROM abstract a
        JOIN edition e ON e.id = a.edition_id
        LEFT JOIN abstract_category c ON c.id = a.category_id
        ${match ? sql`JOIN abstract_search s ON s.abstract_id = a.id JOIN abstract_fts ON abstract_fts.rowid = s.id` : sql``}
        WHERE ${sql.join(where, sql` AND `)}`;
      const order = match
        ? sql`ORDER BY bm25(abstract_fts, 8.0, 1.0, 2.0, 8.0, 1.0), e.meeting_starts_at DESC, a.id`
        : sql`ORDER BY e.meeting_starts_at DESC, coalesce(c.sort_order, 1000000), c.name, a.title, a.id`;
      const [total, rows] = await Promise.all([
        db.all<{ n: number }>(sql`SELECT count(*) AS n ${from}`),
        db.all<SearchRow>(sql`SELECT a.id AS id, a.edition_id AS edition_id, e.slug AS edition_slug,
            e.name AS edition_name, a.code AS code, a.title AS title, a.level AS level, a.format AS format,
            c.name AS topic,
            (SELECT trim(au.first_name || ' ' || au.last_name) FROM author au WHERE au.abstract_id = a.id
              ORDER BY au.is_presenting DESC, au.ordinal LIMIT 1) AS presenting_author
          ${from} ${order} LIMIT ${SEARCH_PAGE_SIZE} OFFSET ${(pageNumber - 1) * SEARCH_PAGE_SIZE}`),
      ]);
      const count = total[0]?.n ?? 0;
      if (rows.length === 0) return { ...empty, total: count };

      // The book number is only the label of an abstract with no stored code, so only the editions of those are
      // numbered.
      const numberOf = new Map<string, number>();
      const uncoded = new Set(rows.filter((r) => !r.code).map((r) => r.edition_id));
      await Promise.all(
        [...uncoded].map(async (editionId) => {
          const { numbered } = await numberAcceptedAbstracts(db, editionId);
          for (const n of numbered) numberOf.set(n.id, n.number);
        }),
      );
      return {
        results: rows.map((r) => ({
          editionSlug: r.edition_slug,
          editionName: r.edition_name,
          id: r.id,
          number: r.code ? null : (numberOf.get(r.id) ?? null),
          code: r.code,
          title: r.title,
          presentingAuthorName: r.presenting_author || null,
          level: r.level,
          format: r.format,
          topic: r.topic,
        })),
        total: count,
        page: pageNumber,
        pageSize: SEARCH_PAGE_SIZE,
      };
    },
  };
}
