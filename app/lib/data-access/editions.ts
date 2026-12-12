import { and, count, desc, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { isUniqueViolation } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import {
  EDITION_STATUSES,
  EDITION_YEAR_MAX,
  EDITION_YEAR_MIN,
  type EditionStatus,
  meetingSlug,
  PAYMENT_INSTRUCTIONS_MAX,
  SEASONS,
  type Season,
} from "../vocab";
import {
  type Actor,
  AlreadyExistsError,
  type DB,
  ForbiddenError,
  can,
  readsMeeting,
  isAdmin,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";
import { PROGRAM_PUBLIC_STATUSES, abstractsArePublic } from "./program-model";
import { registrationWindow } from "./registrations";
import { submissionWindow } from "./abstract-rules";
import { generatedDocMeta } from "./documents";
import { publicEditionSummary, type PublicMeeting } from "./public-abstracts";
import { realMeeting } from "./real-only";

/** One public meeting's accepted abstracts by how they were presented: what the Meetings page chart draws. */
export interface AbstractMix {
  slug: string;
  year: number;
  season: Season;
  oral: number;
  poster: number;
}

export interface EditionInput {
  name: string;
  season: Season;
  year: number;
  status?: EditionStatus;
}

export interface EditionPatch {
  status?: EditionStatus;
  registrationOpensAt?: Date | null;
  registrationClosesAt?: Date | null;
  submissionOpensAt?: Date | null;
  submissionDeadline?: Date | null;
  reviewDeadline?: Date | null;
  abstractsPublicAt?: Date | null;
  abstractWordLimit?: number | null;
  meetingStartsAt?: Date | null;
  meetingEndsAt?: Date | null;
  venueName?: string | null;
  venueAddress?: string | null;
  city?: string | null;
  paymentInstructions?: string | null;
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

// Meetings newest first by year and season (in one year the spring meeting comes before the fall one, so fall is listed
// first), the order every meeting list reads in. An old meeting has no start date, so the date cannot order them.
const newestFirst = [
  desc(schema.edition.year),
  sql`CASE ${schema.edition.season} ${sql.join(
    SEASONS.map((season, i) => sql`WHEN ${season} THEN ${i}`),
    sql` `,
  )} END DESC`,
];

export function createEditions(db: DB) {
  return {
    // Every meeting, for whoever picks one to work on: an admin, and an officer given Meetings or Registrations.
    async list(actor: Actor) {
      if (!can(actor, "meetings") && !can(actor, "registrations")) throw new ForbiddenError();
      return db
        .select()
        .from(schema.edition)
        .orderBy(...newestFirst);
    },

    // The meetings the actor chairs: every meeting for an admin, the granted ones for a chair. The chair landing page.
    async listForChair(actor: Actor) {
      const ids = actor.grants.flatMap((g) =>
        g.role === "chair" && g.editionId ? [g.editionId] : [],
      );
      if (!isAdmin(actor) && ids.length === 0) throw new ForbiddenError();
      return db
        .select()
        .from(schema.edition)
        .where(isAdmin(actor) ? undefined : inArray(schema.edition.id, ids))
        .orderBy(...newestFirst);
    },

    // Admin only. Season must be one of the two values and (season, year) must be
    // unique. The slug is derived from both, e.g. "spring-2027".
    async create(actor: Actor, input: EditionInput) {
      if (!can(actor, "meetings")) throw new ForbiddenError();
      const name = checkedName(input);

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
      if (!can(actor, "meetings")) throw new ForbiddenError();
      const row = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
      if (!row) throw new NotFoundError();
      const name = checkedName(input);
      const clash = await db.query.edition.findFirst({
        where: and(eq(schema.edition.season, input.season), eq(schema.edition.year, input.year)),
      });
      if (clash && clash.id !== editionId) {
        throw new AlreadyExistsError(`A meeting for ${input.season} ${input.year} already exists.`);
      }
      const slug = meetingSlug(input.season, input.year);
      // What was named after the meeting follows it: its generated documents (found by their slug prefix) and its
      // Registration Information page, each only where the new address is free.
      const generated = await db
        .select({ id: schema.document.id, category: schema.document.category })
        .from(schema.document)
        .where(
          and(eq(schema.document.editionId, editionId), eq(schema.document.source, "generated")),
        );
      const renamed = generated.map((doc) => {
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
      const newPage = `registration-${input.year}-${input.season}`;
      await db.batch([
        db
          .update(schema.edition)
          .set({ name, season: input.season, year: input.year, slug })
          .where(eq(schema.edition.id, editionId)),
        ...renamed,
        db
          .update(schema.page)
          .set({ slug: newPage })
          .where(
            and(
              eq(schema.page.slug, `registration-${row.year}-${row.season}`),
              sql`not exists (select 1 from page as p where p.slug = ${newPage})`,
            ),
          ),
      ]);
      return this.getById(actor, editionId);
    },

    // Chair-readable: chair-gated pages (program, speakers, book) load their
    // edition through this, and so do the pages an officer's Meetings or Registrations area opens (readsMeeting).
    async getById(actor: Actor, editionId: string) {
      if (!readsMeeting(actor, editionId)) throw new ForbiddenError();
      const row = await db.query.edition.findFirst({
        where: eq(schema.edition.id, editionId),
      });
      if (!row) throw new NotFoundError();
      return row;
    },

    // Admin edit of status and the registration and submission windows. A
    // deadline cannot fall before its matching opens-at when both are set.
    async update(actor: Actor, editionId: string, patch: EditionPatch) {
      if (!can(actor, "meetings")) throw new ForbiddenError();
      const row = await db.query.edition.findFirst({
        where: eq(schema.edition.id, editionId),
      });
      if (!row) throw new NotFoundError();

      if (patch.status && !EDITION_STATUSES.includes(patch.status)) {
        throw new ValidationError("Unknown meeting status.");
      }

      const regOpens =
        patch.registrationOpensAt !== undefined
          ? patch.registrationOpensAt
          : row.registrationOpensAt;
      const regCloses =
        patch.registrationClosesAt !== undefined
          ? patch.registrationClosesAt
          : row.registrationClosesAt;
      if (regOpens && regCloses && regCloses.getTime() < regOpens.getTime()) {
        throw new ValidationError("Registration deadline cannot be before registration opens.");
      }

      const subOpens =
        patch.submissionOpensAt !== undefined ? patch.submissionOpensAt : row.submissionOpensAt;
      const subDeadline =
        patch.submissionDeadline !== undefined ? patch.submissionDeadline : row.submissionDeadline;
      if (subOpens && subDeadline && subDeadline.getTime() < subOpens.getTime()) {
        throw new ValidationError("Submission deadline cannot be before submission opens.");
      }

      const meetStarts =
        patch.meetingStartsAt !== undefined ? patch.meetingStartsAt : row.meetingStartsAt;
      const meetEnds = patch.meetingEndsAt !== undefined ? patch.meetingEndsAt : row.meetingEndsAt;
      if (meetStarts && meetEnds && meetEnds.getTime() < meetStarts.getTime()) {
        throw new ValidationError("The meeting cannot end before it starts.");
      }

      const status = patch.status ?? row.status;
      if (status === "scheduled" && patch.status !== undefined && !meetStarts) {
        throw new ValidationError("Set when the meeting starts before scheduling it.");
      }

      // The submission form requires a topic, so a meeting opened with none would let authors start what they cannot send.
      if (status === "submission_open" && patch.status !== undefined && row.status !== status) {
        const topic = await db.query.abstractCategory.findFirst({
          columns: { id: true },
          where: eq(schema.abstractCategory.editionId, editionId),
        });
        if (!topic) throw new ValidationError("Add a topic before opening abstract submission.");
      }

      const set: Partial<typeof schema.edition.$inferInsert> = {};
      if (patch.status !== undefined) set.status = patch.status;
      if (patch.registrationOpensAt !== undefined) {
        set.registrationOpensAt = patch.registrationOpensAt;
      }
      if (patch.registrationClosesAt !== undefined) {
        set.registrationClosesAt = patch.registrationClosesAt;
      }
      if (patch.submissionOpensAt !== undefined) {
        set.submissionOpensAt = patch.submissionOpensAt;
      }
      if (patch.submissionDeadline !== undefined) {
        set.submissionDeadline = patch.submissionDeadline;
      }
      if (patch.reviewDeadline !== undefined) set.reviewDeadline = patch.reviewDeadline;
      if (patch.abstractsPublicAt !== undefined) set.abstractsPublicAt = patch.abstractsPublicAt;
      if (patch.abstractWordLimit !== undefined) {
        if (
          patch.abstractWordLimit !== null &&
          (!Number.isInteger(patch.abstractWordLimit) || patch.abstractWordLimit < 1)
        ) {
          throw new ValidationError("The word limit must be a whole number of one or more.");
        }
        set.abstractWordLimit = patch.abstractWordLimit;
      }
      if (patch.meetingStartsAt !== undefined) {
        set.meetingStartsAt = patch.meetingStartsAt;
      }
      if (patch.meetingEndsAt !== undefined) {
        set.meetingEndsAt = patch.meetingEndsAt;
      }
      if (patch.venueName !== undefined) {
        set.venueName = patch.venueName?.trim() || null;
      }
      if (patch.venueAddress !== undefined) {
        set.venueAddress = patch.venueAddress?.trim() || null;
      }
      if (patch.city !== undefined) {
        set.city = patch.city?.trim() || null;
      }
      if (patch.paymentInstructions !== undefined) {
        const instructions = patch.paymentInstructions?.trim() ?? "";
        if (instructions.length > PAYMENT_INSTRUCTIONS_MAX) {
          throw new ValidationError(
            `Keep the payment instructions under ${PAYMENT_INSTRUCTIONS_MAX.toLocaleString("en-US")} characters.`,
          );
        }
        set.paymentInstructions = instructions || null;
      }

      if (Object.keys(set).length > 0) {
        await db.update(schema.edition).set(set).where(eq(schema.edition.id, editionId));
      }
      return this.getById(actor, editionId);
    },

    // Public archive index: every edition at a public stage (scheduled,
    // complete, archived), newest first, each with its accepted-abstract count.
    // No actor: it exposes only meeting metadata and counts, not abstracts.
    // With `slug`, only that meeting (none when it is not public).
    async listPublic(only?: { slug: string }): Promise<PublicMeeting[]> {
      // One trip: the count rides along as a subquery, so a page that reads this beside other reads waits on it once.
      const rows = await db
        .select({
          ...getTableColumns(schema.edition),
          accepted:
            sql<number>`(select count(*) from abstract a where a.edition_id = ${schema.edition}.id and a.status = 'accepted')`.mapWith(
              Number,
            ),
        })
        .from(schema.edition)
        .where(
          and(
            realMeeting,
            inArray(schema.edition.status, [...PROGRAM_PUBLIC_STATUSES]),
            only ? eq(schema.edition.slug, only.slug) : undefined,
          ),
        )
        .orderBy(...newestFirst);
      return rows.map(({ accepted, ...ed }) => ({
        ...publicEditionSummary(ed),
        status: ed.status,
        // A scheduled meeting's abstracts are counted, and so linked, only once they are public.
        abstractCount: abstractsArePublic(ed) ? accepted : 0,
      }));
    },

    /**
     * What the public chart of accepted abstracts draws: for each public meeting whose abstracts are public, how many
     * accepted abstracts went on as a talk and how many as a poster. A meeting with none is left out, so it shows as a
     * gap, never as a zero. No actor: counts only, as in listPublic.
     */
    async abstractMix(): Promise<AbstractMix[]> {
      const rows = await db
        .select({
          ...getTableColumns(schema.edition),
          oral: sql<number>`(select count(*) from abstract a where a.edition_id = ${schema.edition}.id and a.status = 'accepted' and a.format = 'oral')`.mapWith(
            Number,
          ),
          poster:
            sql<number>`(select count(*) from abstract a where a.edition_id = ${schema.edition}.id and a.status = 'accepted' and a.format = 'poster')`.mapWith(
              Number,
            ),
        })
        .from(schema.edition)
        .where(and(realMeeting, inArray(schema.edition.status, [...PROGRAM_PUBLIC_STATUSES])));
      return rows
        .filter((ed) => abstractsArePublic(ed) && ed.oral + ed.poster > 0)
        .map((ed) => ({
          slug: ed.slug,
          year: ed.year,
          season: ed.season,
          oral: ed.oral,
          poster: ed.poster,
        }));
    },

    /** Meetings announced but not yet scheduled, soonest first: what the public sees before a program exists. */
    async listUpcoming() {
      const rows = await db
        .select()
        .from(schema.edition)
        .where(
          and(
            realMeeting,
            inArray(schema.edition.status, [
              "registration_open",
              "submission_open",
              "review",
              "decisions",
              // The program is out, but the meeting is still ahead: it stays the next meeting until it is complete.
              "scheduled",
            ]),
          ),
        )
        // A meeting with no date yet comes after the dated ones, never first.
        .orderBy(sql`${schema.edition.meetingStartsAt} is null`, schema.edition.meetingStartsAt);
      return rows.map((ed) => ({
        ...publicEditionSummary(ed),
        status: ed.status,
        registration: registrationWindow(ed),
        registrationClosesAt: ed.registrationClosesAt,
        submission: submissionWindow(ed),
        submissionDeadline: ed.submissionDeadline,
        abstractsOut: abstractsArePublic(ed),
      }));
    },

    /**
     * How many scheduled meetings' abstracts became public in the span after `from` up to `to`. Nothing writes when the
     * date arrives, so the stored public pages would still hide them until they expire: the cron asks this each minute
     * and purges the pages when it is not none (app/lib/abstracts-open.server.ts).
     */
    async countAbstractsOpenedBetween(from: Date, to: Date): Promise<number> {
      const [row] = await db
        .select({ opened: count() })
        .from(schema.edition)
        .where(
          and(
            realMeeting,
            eq(schema.edition.status, "scheduled"),
            sql`${schema.edition.abstractsPublicAt} > ${from.getTime()}`,
            sql`${schema.edition.abstractsPublicAt} <= ${to.getTime()}`,
          ),
        );
      return row?.opened ?? 0;
    },

    // A meeting for a signed-in member's page (submit, register): a Draft meeting is not open to the public, so only
    // its chairs and admins reach it.
    async getForMember(actor: Actor, slug: string) {
      const row = await this.get(slug);
      if (row.status === "draft" && !isChair(actor, row.id)) throw new NotFoundError();
      return row;
    },

    // Public read by slug, used by the author submission routes to resolve a
    // meeting. No actor: it exposes only meeting metadata, not abstracts.
    async get(slug: string) {
      const row = await db.query.edition.findFirst({
        where: eq(schema.edition.slug, slug),
      });
      if (!row) throw new NotFoundError();
      return row;
    },
  };
}
