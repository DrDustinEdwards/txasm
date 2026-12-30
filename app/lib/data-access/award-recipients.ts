// An award's recipients: the public lists and search, and the writes a chair of the meeting or an admin makes.
import { spaceSlashes } from "../format";
import { sameName } from "./people-names";
import { likeContains } from "@dustinedwards/site-runtime/d1";
import { type AnyColumn, type SQL, and, count, desc, eq, isNull, ne, or, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import {
  type Actor,
  AlreadyExistsError,
  clampSearchTerm,
  type DB,
  ForbiddenError,
  can,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";
import type {
  AwardRecipientInput,
  AwardRecipientPatch,
  AwardSearchFilters,
  AwardSearchResult,
} from "./award-types";
import { inRealMeeting } from "./real-only";

/** The most award recipients one search returns. */
export const AWARD_SEARCH_LIMIT = 200;

// A recipient write is allowed for a platform admin, or for a chair of the
// edition the recipient is tied to. A recipient with no edition is admin-only.
function requireRecipientWriter(actor: Actor, editionId: string | null): void {
  if (can(actor, "awards")) return;
  if (editionId && isChair(actor, editionId)) return;
  throw new ForbiddenError();
}

// The award pages print a school year with an en dash, so a year copied from one is read as typed with a hyphen.
const hyphened = (year: string) => year.replace(/[\u2012-\u2015]/g, "-");

/** The rows of a year: "2025", or a school year however it is stored ("2025-26" and "2025-2026" are one, as are "1999-00" and "1999-2000"). */
function inYear(typed: string): SQL {
  const { year } = schema.awardRecipient;
  const [, from, to] = /^(\d{4})-(?:\d{2})?(\d{2})$/.exec(hyphened(typed)) ?? [];
  return from
    ? sql`${year} in (${`${from}-${to}`}, ${`${from}-${String(Number(from) + 1).slice(0, 2)}${to}`})`
    : eq(year, typed);
}

// A year is one year ("2023") or a school year ("2023-24", "2023-2024"), as the award pages print them.
function cleanYear(raw: string): string {
  const year = hyphened(raw.trim());
  if (!year) throw new ValidationError("Year is required.");
  const match = /^(\d{4})(?:-(\d{2}|\d{4}))?$/.exec(year);
  if (!match || Number(match[1]) < 1900 || Number(match[1]) > 2100) {
    throw new ValidationError("Enter the year like 2024, or a school year like 2023-24.");
  }
  return year;
}

function validateRecipient(input: AwardRecipientInput) {
  const personName = input.personName.trim();
  if (!personName) throw new ValidationError("Recipient name is required.");
  const year = cleanYear(input.year);
  return {
    editionId: input.editionId ?? null,
    year,
    category: input.category?.trim() || null,
    placement: input.placement?.trim() || null,
    personName,
    institution: spaceSlashes(input.institution?.trim() || null),
    mentor: spaceSlashes(input.mentor?.trim() || null),
    sortOrder: input.sortOrder ?? 0,
  };
}

// A recipient's meeting is one on file, and a chair, whose write is tied to their meeting, files it under that meeting's
// year. An admin may file an older record as it was printed.
async function checkMeetingYear(db: DB, actor: Actor, editionId: string | null, year: string) {
  if (!editionId) return;
  const edition = await db.query.edition.findFirst({
    columns: { year: true },
    where: eq(schema.edition.id, editionId),
  });
  if (!edition) throw new ValidationError("Choose a meeting on file.");
  if (!can(actor, "awards") && year !== String(edition.year)) {
    throw new ValidationError(`An award of this meeting is filed under ${edition.year}.`);
  }
}

/** Whether two rows may be the same win: one meeting, or either names none. */
export const maybeSameMeeting = (a: string | null, b: string | null) => !a || !b || a === b;

// The same person for the same award, meeting, category and place twice is one row entered twice.
async function refuseTwin(
  db: DB,
  awardId: string,
  values: {
    editionId: string | null;
    year: string;
    personName: string;
    category: string | null;
    placement: string | null;
  },
  exceptId?: string,
): Promise<void> {
  // The names are compared here, not in SQL: SQLite's lower() leaves accented capitals alone ("Álvaro").
  const name = values.personName.toLowerCase();
  const candidates = await db.query.awardRecipient.findMany({
    columns: { editionId: true, personName: true },
    where: and(
      eq(schema.awardRecipient.awardId, awardId),
      eq(schema.awardRecipient.year, values.year),
      values.category
        ? eq(schema.awardRecipient.category, values.category)
        : isNull(schema.awardRecipient.category),
      values.placement
        ? eq(schema.awardRecipient.placement, values.placement)
        : isNull(schema.awardRecipient.placement),
      exceptId ? ne(schema.awardRecipient.id, exceptId) : undefined,
    ),
  });
  if (
    candidates.some(
      (c) => c.personName.toLowerCase() === name && maybeSameMeeting(c.editionId, values.editionId),
    )
  )
    throw new AlreadyExistsError("That recipient is already listed for that year.");
}

const recipientColumns = {
  id: schema.awardRecipient.id,
  year: schema.awardRecipient.year,
  category: schema.awardRecipient.category,
  placement: schema.awardRecipient.placement,
  personName: schema.awardRecipient.personName,
  institution: schema.awardRecipient.institution,
  mentor: schema.awardRecipient.mentor,
  editionId: schema.awardRecipient.editionId,
  sortOrder: schema.awardRecipient.sortOrder,
  personId: schema.awardRecipient.personId,
  mentorPersonId: schema.awardRecipient.mentorPersonId,
};

// The person ids a row carries are not sent on.
function withoutPeople<T extends { personId: string | null; mentorPersonId: string | null }>(
  rows: T[],
): Array<Omit<T, "personId" | "mentorPersonId">> {
  return rows.map(({ personId: _person, mentorPersonId: _mentor, ...row }) => row);
}

/** Every recipient of an award, saying which are a test meeting's: the admin sees those, the public pages do not. */
export async function recipientsForAward(db: DB, awardId: string) {
  return withoutPeople(
    await db
      .select({
        ...recipientColumns,
        isTest: sql`not ${inRealMeeting(schema.awardRecipient.editionId)}`.mapWith(Boolean),
      })
      .from(schema.awardRecipient)
      .where(eq(schema.awardRecipient.awardId, awardId))
      .orderBy(
        // Years newest first by their first four digits ("2023-24" is 2023), whatever sort order each row holds.
        desc(sql`cast(substr(${schema.awardRecipient.year}, 1, 4) as integer)`),
        desc(schema.awardRecipient.year),
        schema.awardRecipient.sortOrder,
        schema.awardRecipient.placement,
        schema.awardRecipient.personName,
      ),
  );
}

export function createAwardRecipients(db: DB) {
  return {
    /** Public, read-only: how many recipients the awards list. */
    async count(): Promise<number> {
      const [row] = await db
        .select({ n: count() })
        .from(schema.awardRecipient)
        .where(inRealMeeting(schema.awardRecipient.editionId));
      return row?.n ?? 0;
    },

    /** For the admin's pages. */
    async listForAward(awardId: string) {
      return recipientsForAward(db, awardId);
    },

    async create(actor: Actor, input: AwardRecipientInput) {
      requireRecipientWriter(actor, input.editionId ?? null);
      const parent = await db.query.award.findFirst({
        where: eq(schema.award.id, input.awardId),
      });
      if (!parent) throw new NotFoundError("award not found");
      const values = validateRecipient(input);
      await checkMeetingYear(db, actor, values.editionId, values.year);
      await refuseTwin(db, input.awardId, values);
      const [created] = await db
        .insert(schema.awardRecipient)
        .values({ awardId: input.awardId, ...values })
        .returning();
      return created;
    },

    async update(actor: Actor, id: string, patch: AwardRecipientPatch) {
      const row = await db.query.awardRecipient.findFirst({
        where: eq(schema.awardRecipient.id, id),
      });
      if (!row) throw new NotFoundError();
      // The actor must be allowed for the recipient's current edition, and, when
      // moving it to another edition, for the destination too.
      requireRecipientWriter(actor, row.editionId);
      if (patch.editionId !== undefined) {
        requireRecipientWriter(actor, patch.editionId ?? null);
      }

      const set: Partial<typeof schema.awardRecipient.$inferInsert> = {};
      if (patch.editionId !== undefined) {
        set.editionId = patch.editionId ?? null;
        // An abstract belongs to one meeting: moved to another, the record no longer points at it.
        if ((patch.editionId ?? null) !== row.editionId) set.abstractId = null;
      }
      if (patch.year !== undefined) {
        set.year = cleanYear(patch.year);
      }
      if (patch.category !== undefined) {
        set.category = patch.category?.trim() || null;
      }
      if (patch.placement !== undefined) {
        set.placement = patch.placement?.trim() || null;
      }
      if (patch.personName !== undefined) {
        const personName = patch.personName.trim();
        if (!personName) throw new ValidationError("Recipient name is required.");
        set.personName = personName;
        // A different name is a different human: the old person link and the abstract it found go.
        if (!sameName(personName, row.personName)) {
          set.personId = null;
          set.abstractId = null;
        }
      }
      if (patch.institution !== undefined) {
        set.institution = spaceSlashes(patch.institution?.trim() || null);
      }
      if (patch.mentor !== undefined) {
        set.mentor = spaceSlashes(patch.mentor?.trim() || null);
        if (!sameName(set.mentor ?? "", row.mentor ?? "")) {
          set.mentorPersonId = null;
        }
      }
      if (patch.sortOrder !== undefined) set.sortOrder = patch.sortOrder;

      if (set.editionId !== undefined || set.year !== undefined) {
        await checkMeetingYear(
          db,
          actor,
          set.editionId !== undefined ? set.editionId : row.editionId,
          set.year ?? row.year,
        );
      }
      if (Object.keys(set).length > 0) {
        // Editing a row into a copy of another is the same mistake as entering it twice.
        await refuseTwin(
          db,
          row.awardId,
          {
            editionId: set.editionId !== undefined ? set.editionId : row.editionId,
            year: set.year ?? row.year,
            personName: set.personName ?? row.personName,
            category: set.category !== undefined ? set.category : row.category,
            placement: set.placement !== undefined ? set.placement : row.placement,
          },
          id,
        );
        await db.update(schema.awardRecipient).set(set).where(eq(schema.awardRecipient.id, id));
      }
      return db.query.awardRecipient.findFirst({
        where: eq(schema.awardRecipient.id, id),
      });
    },

    async remove(actor: Actor, id: string) {
      const row = await db.query.awardRecipient.findFirst({
        where: eq(schema.awardRecipient.id, id),
      });
      if (!row) throw new NotFoundError();
      requireRecipientWriter(actor, row.editionId);
      await db.delete(schema.awardRecipient).where(eq(schema.awardRecipient.id, id));
      return { id };
    },

    // Public search across person, institution, mentor, year, and award name and
    // slug, with optional award/year/institution filters. Every term is bound as
    // a query parameter, never string-interpolated, and matches as typed: its %,
    // _ and backslash are escaped (site-runtime likeContains, ESCAPE '\\'), so "50%"
    // or "E_coli" is not a wildcard, as in public-abstracts.ts.
    // At most AWARD_SEARCH_LIMIT rows, newest year first; `more` says a broad search left some out, so the page can say
    // it shows the first ones rather than all.
    async search(
      query: string,
      filters: AwardSearchFilters = {},
    ): Promise<{ results: AwardSearchResult[]; more: boolean }> {
      const term = clampSearchTerm(query);
      const conditions = [];
      const contains = (column: AnyColumn, value: string): SQL => likeContains(column, value);
      if (term) {
        conditions.push(
          or(
            contains(schema.awardRecipient.personName, term),
            contains(schema.awardRecipient.institution, term),
            contains(schema.awardRecipient.mentor, term),
            contains(schema.awardRecipient.year, hyphened(term)),
            contains(schema.award.name, term),
            contains(schema.award.slug, term),
          ),
        );
      }
      if (filters.awardSlug) {
        conditions.push(eq(schema.award.slug, filters.awardSlug));
      }
      if (filters.year) {
        conditions.push(inYear(filters.year));
      }
      if (filters.institution) {
        conditions.push(
          contains(schema.awardRecipient.institution, clampSearchTerm(filters.institution)),
        );
      }

      // One row past the limit is read only to learn that there are more.
      const rows = await db
        .select({
          ...recipientColumns,
          awardSlug: schema.award.slug,
          awardName: schema.award.name,
        })
        .from(schema.awardRecipient)
        .innerJoin(schema.award, eq(schema.awardRecipient.awardId, schema.award.id))
        .where(and(inRealMeeting(schema.awardRecipient.editionId), ...conditions))
        .orderBy(
          desc(schema.awardRecipient.year),
          schema.award.sortOrder,
          schema.awardRecipient.sortOrder,
          schema.awardRecipient.placement,
        )
        .limit(AWARD_SEARCH_LIMIT + 1);
      return {
        results: withoutPeople(rows.slice(0, AWARD_SEARCH_LIMIT)),
        more: rows.length > AWARD_SEARCH_LIMIT,
      };
    },
  };
}
