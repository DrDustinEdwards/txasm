import { and, desc, eq, getTableColumns, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { isUniqueViolation } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import {
  EDITION_YEAR_MAX,
  EDITION_YEAR_MIN,
  type EditionStatus,
  meetingSlug,
  type Season,
} from "../vocab";
import {
  type Actor,
  AlreadyExistsError,
  type DB,
  ForbiddenError,
  can,
  NotFoundError,
  ValidationError,
} from "./core";
import { generatedDocMeta } from "./document-generation";

// Making a meeting and moving it to another season or year, and the rules a new meeting and an existing one share.

const { testToken: _testToken, ...shownColumns } = getTableColumns(schema.edition);
/** Every column but the test meeting's link token, which only admins read (test-meetings.ts tokenFor). */
export const EDITION_COLUMNS = shownColumns;

// The two stages that need something set first, for a new meeting and an existing one alike.
export async function assertStageReady(
  status: EditionStatus,
  startsAt: Date | null,
  hasTopic: () => Promise<boolean>,
) {
  if (status === "scheduled" && !startsAt) {
    throw new ValidationError("Set when the meeting starts before scheduling it.");
  }
  // The submission form requires a topic, so a meeting opened with none would let authors start what they cannot send.
  if (status === "submission_open" && !(await hasTopic())) {
    throw new ValidationError("Add a topic before opening abstract submission.");
  }
}

export interface EditionInput {
  name: string;
  season: Season;
  year: number;
  status?: EditionStatus;
}

// A new meeting's Registration Information text (lib/registration-info.server.ts) starts as a draft copy of the last edited
// meeting's, so the standing questions carry over; organizers change its contacts and hotel in Carrel and publish it.
async function registrationPageStatement(
  db: DB,
  ed: { year: number; season: Season },
): Promise<{ statement: BatchItem<"sqlite"> } | null> {
  const [latest] = await db
    .select()
    .from(schema.page)
    .where(sql`${schema.page.slug} GLOB 'registration-[0-9][0-9][0-9][0-9]-*'`)
    .orderBy(desc(schema.page.updatedAt))
    .limit(1);
  if (!latest) return null;
  const now = new Date();
  // Wrapped, so awaiting it hands the statement back to run in the caller's batch instead of running it here.
  return {
    statement: db
      .insert(schema.page)
      .values({
        ...latest,
        slug: `registration-${ed.year}-${ed.season}`,
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing(),
  };
}

// A new meeting and a renamed one are held to the same rules: one of the two seasons, a four-digit year and a name.
// Gives back the name, trimmed.
function checkedName(input: EditionInput): string {
  if (input.season !== "spring" && input.season !== "fall") {
    throw new ValidationError("Season must be spring or fall.");
  }
  if (
    !Number.isInteger(input.year) ||
    input.year < EDITION_YEAR_MIN ||
    input.year > EDITION_YEAR_MAX
  ) {
    throw new ValidationError(`Year must be from ${EDITION_YEAR_MIN} to ${EDITION_YEAR_MAX}.`);
  }
  const name = input.name.trim();
  if (!name) throw new ValidationError("Name is required.");
  return name;
}

export function createEditionSetup(db: DB) {
  return {
    // Admin only. Season must be one of the two values and (season, year) must be
    // unique. The slug is derived from both, e.g. "spring-2027".
    async create(actor: Actor, input: EditionInput) {
      if (!can(actor, "meetings")) throw new ForbiddenError();
      const name = checkedName(input);
      await assertStageReady(input.status ?? "draft", null, async () => false);

      const existing = await db.query.edition.findFirst({
        where: and(eq(schema.edition.season, input.season), eq(schema.edition.year, input.year)),
      });
      if (existing) {
        throw new AlreadyExistsError(`A meeting for ${input.season} ${input.year} already exists.`);
      }

      try {
        // The meeting and its Registration Information page are made together, so a failure leaves neither.
        const page = await registrationPageStatement(db, input);
        const insert = db
          .insert(schema.edition)
          .values({
            slug: meetingSlug(input.season, input.year),
            name,
            season: input.season,
            year: input.year,
            status: input.status ?? "draft",
          })
          .returning();
        const [[created]] = page
          ? await db.batch([insert, page.statement])
          : await db.batch([insert]);
        return created;
      } catch (error) {
        // Two admins saving the same meeting at once: the unique index answers the one that checked too early.
        if (isUniqueViolation(error)) {
          throw new AlreadyExistsError(
            `A meeting for ${input.season} ${input.year} already exists.`,
          );
        }
        throw error;
      }
    },

    // Admin only: fixes a meeting's name, season or year after it was made. The web address follows season and year,
    // so changing either moves the meeting's pages; the same season and year as another meeting is refused.
    async rename(actor: Actor, editionId: string, input: EditionInput) {
      if (!can(actor, "meetings", editionId)) throw new ForbiddenError();
      const row = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
      if (!row) throw new NotFoundError();
      const name = checkedName(input);
      // Its seat is one no real meeting needs; moved to another, it would shut the real one out.
      if (row.isTest && (input.season !== row.season || input.year !== row.year)) {
        throw new ValidationError("A test meeting keeps its season and year.");
      }
      const clash = await db.query.edition.findFirst({
        where: and(eq(schema.edition.season, input.season), eq(schema.edition.year, input.year)),
      });
      if (clash && clash.id !== editionId) {
        throw new AlreadyExistsError(`A meeting for ${input.season} ${input.year} already exists.`);
      }
      const slug = row.isTest ? row.slug : meetingSlug(input.season, input.year);
      // What was named after the meeting follows it: its generated documents (found by their slug prefix) and its
      // Registration Information page, each only where the new address is free.
      const generated = await db
        .select({ id: schema.document.id, category: schema.document.category })
        .from(schema.document)
        .where(
          and(eq(schema.document.editionId, editionId), eq(schema.document.source, "generated")),
        );
      const documents = generated.map((doc) => {
        const meta = generatedDocMeta(doc.category, {
          slug,
          name,
          year: input.year,
          season: input.season,
        });
        return db
          .update(schema.document)
          .set({ slug: meta.slug, title: meta.title, year: meta.year, season: meta.season })
          .where(
            and(
              eq(schema.document.id, doc.id),
              sql`not exists (select 1 from document as d where d.slug = ${meta.slug} and d.id <> ${doc.id})`,
            ),
          );
      });
      const oldPage = `registration-${row.year}-${row.season}`;
      const newPage = `registration-${input.year}-${input.season}`;
      const [, [renamed]] = await db.batch([
        // A page's revisions name it by its slug, so they follow it within the batch and are checked at its end.
        db.run(sql`PRAGMA defer_foreign_keys = on`),
        db
          .update(schema.edition)
          .set({ name, season: input.season, year: input.year, slug })
          .where(eq(schema.edition.id, editionId))
          .returning(EDITION_COLUMNS),
        ...documents,
        db
          .update(schema.page)
          .set({ slug: newPage })
          .where(
            and(
              eq(schema.page.slug, oldPage),
              sql`not exists (select 1 from page as p where p.slug = ${newPage})`,
            ),
          ),
        db
          .update(schema.pageRevision)
          .set({ pageSlug: newPage })
          .where(
            and(
              eq(schema.pageRevision.pageSlug, oldPage),
              sql`not exists (select 1 from page as p where p.slug = ${oldPage})`,
            ),
          ),
      ]);
      return renamed!;
    },
  };
}
