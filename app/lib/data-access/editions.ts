import { and, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { inList, isUniqueViolation } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { EDITION_STATUSES, type EditionStatus, type Season } from "../vocab";
import {
  type Actor,
  AlreadyExistsError,
  type DB,
  ForbiddenError,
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

export function createEditions(db: DB) {
  return {
    async list(actor: Actor) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      return db.select().from(schema.edition).orderBy(desc(schema.edition.meetingStartsAt));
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
        .orderBy(desc(schema.edition.meetingStartsAt));
    },

    // Admin only. Season must be one of the two values and (season, year) must be
    // unique. The slug is derived from both, e.g. "spring-2027".
    async create(actor: Actor, input: EditionInput) {
      if (!isAdmin(actor)) throw new ForbiddenError();

      if (input.season !== "spring" && input.season !== "fall") {
        throw new ValidationError("Season must be spring or fall.");
      }
      if (!Number.isInteger(input.year) || input.year < 1941 || input.year > 2200) {
        throw new ValidationError("Year must be a four-digit year.");
      }
      const name = input.name.trim();
      if (!name) throw new ValidationError("Name is required.");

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
            slug: `${input.season}-${input.year}`,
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
      if (!isAdmin(actor)) throw new ForbiddenError();
      const row = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
      if (!row) throw new NotFoundError();
      if (input.season !== "spring" && input.season !== "fall") {
        throw new ValidationError("Season must be spring or fall.");
      }
      if (!Number.isInteger(input.year) || input.year < 1941 || input.year > 2200) {
        throw new ValidationError("Year must be a four-digit year.");
      }
      const name = input.name.trim();
      if (!name) throw new ValidationError("Name is required.");
      const clash = await db.query.edition.findFirst({
        where: and(eq(schema.edition.season, input.season), eq(schema.edition.year, input.year)),
      });
      if (clash && clash.id !== editionId) {
        throw new AlreadyExistsError(`A meeting for ${input.season} ${input.year} already exists.`);
      }
      const slug = `${input.season}-${input.year}`;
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
    // edition through this. isChair already includes platform admins.
    async getById(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const row = await db.query.edition.findFirst({
        where: eq(schema.edition.id, editionId),
      });
      if (!row) throw new NotFoundError();
      return row;
    },

    // Admin edit of status and the registration and submission windows. A
    // deadline cannot fall before its matching opens-at when both are set.
    async update(actor: Actor, editionId: string, patch: EditionPatch) {
      if (!isAdmin(actor)) throw new ForbiddenError();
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
        if (instructions.length > 1500) {
          throw new ValidationError("Keep the payment instructions under 1,500 characters.");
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
    async listPublic(): Promise<PublicMeeting[]> {
      const rows = await db
        .select()
        .from(schema.edition)
        .where(inArray(schema.edition.status, [...PROGRAM_PUBLIC_STATUSES]))
        .orderBy(desc(schema.edition.meetingStartsAt));
      if (rows.length === 0) return [];
      const counts = await db
        .select({
          editionId: schema.abstract.editionId,
          count: count(),
        })
        .from(schema.abstract)
        .where(
          and(
            inList(
              schema.abstract.editionId,
              rows.map((r) => r.id),
            ),
            eq(schema.abstract.status, "accepted"),
          ),
        )
        .groupBy(schema.abstract.editionId);
      const countByEdition = new Map(counts.map((c) => [c.editionId, c.count]));
      return rows.map((ed) => ({
        ...publicEditionSummary(ed),
        status: ed.status,
        // A scheduled meeting's abstracts are counted, and so linked, only once they are public.
        abstractCount: abstractsArePublic(ed) ? (countByEdition.get(ed.id) ?? 0) : 0,
      }));
    },

    /** Meetings announced but not yet scheduled, soonest first: what the public sees before a program exists. */
    async listUpcoming() {
      const rows = await db
        .select()
        .from(schema.edition)
        .where(
          inArray(schema.edition.status, [
            "registration_open",
            "submission_open",
            "review",
            "decisions",
            // The program is out, but the meeting is still ahead: it stays the next meeting until it is complete.
            "scheduled",
          ]),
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

// Abstract categories, per edition. Admin manages them; authors read them to
// pick one on the submission form. Hard delete is fine (no active flag).
export function createAbstractCategories(db: DB) {
  return {
    async listForEdition(actor: Actor, editionId: string) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      return db
        .select()
        .from(schema.abstractCategory)
        .where(eq(schema.abstractCategory.editionId, editionId))
        .orderBy(schema.abstractCategory.sortOrder, schema.abstractCategory.name);
    },

    // Author-facing read for the submission form. Any signed-in user picks one,
    // so this is not admin-gated; it exposes only category names.
    async listForSubmission(editionId: string) {
      return db
        .select()
        .from(schema.abstractCategory)
        .where(eq(schema.abstractCategory.editionId, editionId))
        .orderBy(schema.abstractCategory.sortOrder, schema.abstractCategory.name);
    },

    async create(actor: Actor, input: { editionId: string; name: string; sortOrder?: number }) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const name = input.name.trim();
      if (!name) throw new ValidationError("Name is required.");

      const existing = await db.query.abstractCategory.findFirst({
        where: and(
          eq(schema.abstractCategory.editionId, input.editionId),
          // Names that differ only by case are the same topic.
          sql`lower(${schema.abstractCategory.name}) = ${name.toLowerCase()}`,
        ),
      });
      if (existing) {
        throw new AlreadyExistsError(`A category named "${name}" already exists for this meeting.`);
      }

      const edition = await db.query.edition.findFirst({
        columns: { id: true },
        where: eq(schema.edition.id, input.editionId),
      });
      if (!edition) throw new NotFoundError("meeting not found");

      const [created] = await db
        .insert(schema.abstractCategory)
        .values({
          editionId: input.editionId,
          name,
          sortOrder: input.sortOrder ?? 0,
        })
        .returning();
      return created;
    },

    async update(actor: Actor, id: string, patch: { name?: string; sortOrder?: number }) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const row = await db.query.abstractCategory.findFirst({
        where: eq(schema.abstractCategory.id, id),
      });
      if (!row) throw new NotFoundError();

      const set: Partial<typeof schema.abstractCategory.$inferInsert> = {};
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (!name) throw new ValidationError("Name is required.");
        if (name !== row.name) {
          const dupe = await db.query.abstractCategory.findFirst({
            where: and(
              eq(schema.abstractCategory.editionId, row.editionId),
              sql`lower(${schema.abstractCategory.name}) = ${name.toLowerCase()}`,
              ne(schema.abstractCategory.id, id),
            ),
          });
          if (dupe) {
            throw new AlreadyExistsError(
              `A category named "${name}" already exists for this meeting.`,
            );
          }
        }
        set.name = name;
      }
      if (patch.sortOrder !== undefined) set.sortOrder = patch.sortOrder;

      if (Object.keys(set).length > 0) {
        await db.update(schema.abstractCategory).set(set).where(eq(schema.abstractCategory.id, id));
      }
      return db.query.abstractCategory.findFirst({
        where: eq(schema.abstractCategory.id, id),
      });
    },

    async remove(actor: Actor, id: string) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const row = await db.query.abstractCategory.findFirst({
        where: eq(schema.abstractCategory.id, id),
      });
      if (!row) throw new NotFoundError();
      // abstract.category_id has no ON DELETE, so a topic in use is refused rather than failing the foreign key.
      const used = await db.query.abstract.findFirst({
        columns: { id: true },
        where: eq(schema.abstract.categoryId, id),
      });
      if (used)
        throw new ValidationError("This topic is in use by abstracts, so it cannot be removed.");
      await db.delete(schema.abstractCategory).where(eq(schema.abstractCategory.id, id));
      return { id };
    },
  };
}
