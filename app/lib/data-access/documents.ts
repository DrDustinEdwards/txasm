import { logEvent } from "@dustinedwards/site-runtime/log";
import { slugify } from "@drdustinedwards/site-helpers/slug";
import { type SQL, and, desc, eq, getTableColumns, inArray, isNull, or, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { inRealMeeting, realMeeting } from "./real-only";
import { type Season } from "../vocab";
import {
  allowedMimeTypesForCategory,
  DOCUMENT_STATUSES,
  type DocumentCategory,
  type DocumentStatus,
  fileKindForMime,
  PDF_MIME_TYPE,
  wrongFileType,
} from "../document-vocab";
import {
  type Actor,
  AlreadyExistsError,
  type DB,
  ForbiddenError,
  can,
  NotFoundError,
  ValidationError,
} from "./core";
import {
  assertDocumentCategory,
  assertDocumentWrite,
  createDocumentGeneration,
} from "./document-generation";

export interface DocumentUploadInput {
  category: DocumentCategory;
  title: string;
  year?: number | null;
  season?: Season | null;
  editionId?: string | null;
  editor?: string | null;
  r2Key?: string | null;
  fileName?: string | null;
  // The uploaded file's MIME. fileKind is derived from it, so the stored kind
  // always matches the real file. Defaults to PDF when omitted (generated docs).
  mimeType?: string;
  slug?: string;
  sortOrder?: number;
  /** Published once its file is stored (publish): refused here first when it could not be. */
  publish?: boolean;
}

export interface DocumentPatch {
  category?: DocumentCategory;
  status?: DocumentStatus;
  title?: string;
  year?: number | null;
  season?: Season | null;
  editionId?: string | null;
  editor?: string | null;
  r2Key?: string | null;
  fileName?: string | null;
  slug?: string;
  sortOrder?: number;
}

// What a visitor may read: published, and not of a test meeting (docs/test-meeting.md).
const publicDocument = and(
  eq(schema.document.status, "published"),
  inRealMeeting(schema.document.editionId),
);

// A linked document's season and year are its meeting's, read through the link; the stored pair is an unlinked one's.
// The names are written out: Drizzle drops the table from a column in a one-table select.
const year = sql<
  number | null
>`coalesce((select e.year from edition e where e.id = document.edition_id), document.year)`;
const season = sql<Season | null>`coalesce((select e.season from edition e where e.id = document.edition_id), document.season)`;
const COLUMNS = { ...getTableColumns(schema.document), year, season };

// A generated document is published once it has a file (a failed run keeps the one before it), a newsletter once its season and year say where the Archives list
// it, and a brand image never.
function assertPublishable(
  row: {
    source: string;
    r2Key: string | null;
    category: string;
    season: Season | null;
    year: number | null;
  },
  /** Asked before an upload starts, to refuse what could never be published: the file is checked when it is. */
  fileToCome = false,
) {
  if (row.category === "brand_image") {
    throw new ValidationError("Brand images are internal and cannot be published.");
  }
  if (row.category === "newsletter" && (!row.season || !row.year)) {
    throw new ValidationError("Choose the newsletter's season and year before publishing it.");
  }
  if (!row.r2Key && !fileToCome) {
    // An upload that was cut off leaves a row with no file: its public link would be a 404.
    throw new ValidationError(
      row.source === "generated"
        ? "Generate the document before publishing it."
        : "Upload the file again before publishing it.",
    );
  }
}

export function createDocuments(db: DB) {
  const select = () => db.select(COLUMNS).from(schema.document);
  const find = async (where: SQL) => (await select().where(where).limit(1))[0];

  return {
    ...createDocumentGeneration(db),
    async listByCategory(category: DocumentCategory) {
      return select()
        .where(and(eq(schema.document.category, category), publicDocument))
        .orderBy(schema.document.sortOrder, desc(year), schema.document.title);
    },

    // Every published program and abstract book, with the slug of its meeting (the one the admin linked it to, else the
    // one on file for its season and year, whatever its stage; null when there is none): what meetingDocs
    // (meeting-display.ts) matches to meetings. One small read for the whole archive.
    async listMeetingDocuments() {
      return db
        .select({
          slug: schema.document.slug,
          category: schema.document.category,
          editionSlug: schema.edition.slug,
          year,
          season,
          updatedAt: schema.document.updatedAt,
        })
        .from(schema.document)
        .leftJoin(
          schema.edition,
          and(
            realMeeting,
            or(
              eq(schema.edition.id, schema.document.editionId),
              and(
                isNull(schema.document.editionId),
                eq(schema.edition.year, schema.document.year),
                eq(schema.edition.season, schema.document.season),
              ),
            ),
          ),
        )
        .where(and(inArray(schema.document.category, ["program", "abstract_book"]), publicDocument))
        .orderBy(schema.document.sortOrder, desc(year), schema.document.slug);
    },

    // The newest published documents of these categories, each with the date it belongs to: the end of its meeting when
    // the meeting is on file (linked by id, else the one of the same season and year) and over, else the day the file was
    // added. Adding fifty archive PDFs in one import must not date them all that day.
    async listRecent(categories: readonly DocumentCategory[], limit: number) {
      const meetingEnd = (match: SQL) =>
        sql`(select coalesce(e.meeting_ends_at, e.meeting_starts_at) from edition e where ${match} and e.is_test = 0 and coalesce(e.meeting_ends_at, e.meeting_starts_at) <= ${Date.now()} limit 1)`;
      const publishedAt = sql<number>`coalesce(${meetingEnd(sql`e.id = ${schema.document.editionId}`)}, ${meetingEnd(sql`e.year = ${year} and e.season = ${season}`)}, ${schema.document.createdAt})`;
      const rows = await db
        .select({ document: COLUMNS, publishedAt })
        .from(schema.document)
        .where(and(inArray(schema.document.category, [...categories]), publicDocument))
        .orderBy(desc(publishedAt), desc(year), schema.document.slug)
        .limit(limit);
      return rows.map((row) => ({ ...row.document, publishedAt: new Date(row.publishedAt) }));
    },

    async getBySlug(slug: string) {
      const row = await find(and(eq(schema.document.slug, slug), publicDocument)!);
      if (!row || row.category === "brand_image") return null;
      return row;
    },

    // Resolve a document for the serve routes. A published document is public, so
    // the actor may be null. A draft or generated document is visible only to an
    // admin or a chair of its meeting, matching the write gate. Throws NotFound
    // when the slug is unknown and Forbidden when an unpublished doc is not the
    // caller's to see. A test meeting's document is kept to those who may open
    // that meeting by the guard in front of the route (test-meeting-guard.server.ts).
    async getForServe(actor: Actor | null, slug: string) {
      const row = await find(eq(schema.document.slug, slug));
      if (!row) throw new NotFoundError();
      // Brand images are internal: never public, even if a row was published.
      if (row.status === "published" && row.category !== "brand_image") return row;
      if (!actor) throw new ForbiddenError();
      assertDocumentWrite(actor, row.editionId);
      return row;
    },

    async listAll(actor: Actor, category?: DocumentCategory) {
      if (!can(actor, "content")) throw new ForbiddenError();
      const where = category
        ? eq(schema.document.category, assertDocumentCategory(category))
        : undefined;
      return select()
        .where(where)
        .orderBy(schema.document.category, desc(year), schema.document.title);
    },

    async create(actor: Actor, input: DocumentUploadInput) {
      assertDocumentWrite(actor, input.editionId ?? null);
      const category = assertDocumentCategory(input.category);
      const title = input.title.trim();
      if (!title) throw new ValidationError("Document title is required.");
      const slug = slugify(input.slug || title);
      if (!slug) throw new ValidationError("Document slug is required.");
      const clash = await db.query.document.findFirst({
        where: eq(schema.document.slug, slug),
      });
      if (clash) {
        throw new AlreadyExistsError(`A document with slug "${slug}" already exists.`);
      }
      if (input.publish) {
        const { season = null, year = null } = input;
        assertPublishable({ source: "uploaded", r2Key: null, category, season, year }, true);
      }
      const mimeType = input.mimeType ?? PDF_MIME_TYPE;
      const [created] = await db
        .insert(schema.document)
        .values({
          category,
          source: "uploaded",
          status: "draft",
          title,
          year: input.year ?? null,
          season: input.season ?? null,
          editionId: input.editionId ?? null,
          editor: input.editor?.trim() || null,
          r2Key: input.r2Key ?? null,
          fileName: input.fileName ?? null,
          mimeType,
          fileKind: fileKindForMime(mimeType),
          slug,
          sortOrder: input.sortOrder ?? 0,
        })
        .returning();
      return created;
    },

    async update(actor: Actor, id: string, patch: DocumentPatch) {
      const row = await find(eq(schema.document.id, id));
      if (!row) throw new NotFoundError();
      assertDocumentWrite(actor, row.editionId);
      // Moving it to another meeting needs the right to write there too, as awards do.
      if (patch.editionId !== undefined && patch.editionId !== row.editionId) {
        assertDocumentWrite(actor, patch.editionId);
      }

      const set: Partial<typeof schema.document.$inferInsert> = {};
      if (patch.category !== undefined) {
        set.category = assertDocumentCategory(patch.category);
        if (
          set.category !== row.category &&
          !allowedMimeTypesForCategory(set.category).includes(row.mimeType)
        ) {
          throw new ValidationError(wrongFileType(set.category));
        }
      }
      if (patch.status !== undefined) {
        if (!DOCUMENT_STATUSES.includes(patch.status)) {
          throw new ValidationError("Choose a valid document status.");
        }
        set.status = patch.status;
      }
      if (patch.title !== undefined) {
        const title = patch.title.trim();
        if (!title) throw new ValidationError("Document title is required.");
        set.title = title;
      }
      if (patch.slug !== undefined) {
        const slug = slugify(patch.slug || (set.title ?? row.title));
        if (!slug) throw new ValidationError("Document slug is required.");
        if (slug !== row.slug) {
          const clash = await db.query.document.findFirst({
            where: eq(schema.document.slug, slug),
          });
          if (clash) {
            throw new AlreadyExistsError(`A document with slug "${slug}" already exists.`);
          }
        }
        set.slug = slug;
      }
      if (patch.year !== undefined) set.year = patch.year;
      if (patch.season !== undefined) set.season = patch.season;
      if (patch.editionId !== undefined) set.editionId = patch.editionId;
      if (patch.editor !== undefined) set.editor = patch.editor?.trim() || null;
      if (patch.r2Key !== undefined) set.r2Key = patch.r2Key;
      if (patch.fileName !== undefined) set.fileName = patch.fileName;
      if (patch.sortOrder !== undefined) set.sortOrder = patch.sortOrder;
      const next = { ...row, ...set };
      if (next.status === "published") assertPublishable(next);

      if (Object.keys(set).length > 0) {
        await db.update(schema.document).set(set).where(eq(schema.document.id, id));
      }
      return find(eq(schema.document.id, id));
    },

    // The stored file goes first (deleteFile is the caller's bucket call), then the row. A file that cannot be
    // deleted keeps the row, so nothing is left in storage with no row to find it by, and pressing remove again
    // retries; a row that fails to delete after the file went leaves a document without a file, which the same retry clears.
    async remove(
      actor: Actor,
      id: string,
      deleteFile?: (file: { r2Key: string; source: string }) => Promise<void>,
    ) {
      const row = await db.query.document.findFirst({
        where: eq(schema.document.id, id),
      });
      if (!row) throw new NotFoundError();
      assertDocumentWrite(actor, row.editionId);
      if (row.r2Key && deleteFile) {
        try {
          await deleteFile({ r2Key: row.r2Key, source: row.source });
        } catch (error) {
          logEvent(
            "document_file_not_deleted",
            { documentId: id, reason: error instanceof Error ? error.message : String(error) },
            { level: "error" },
          );
          throw new ValidationError(
            "The stored file could not be deleted, so the document was kept. Try again in a moment.",
          );
        }
      }
      // Only the row whose file was just deleted: one given a new file meanwhile keeps its row, so that file is not left
      // in storage with nothing to find it by.
      await db
        .delete(schema.document)
        .where(
          and(
            eq(schema.document.id, id),
            row.r2Key ? eq(schema.document.r2Key, row.r2Key) : isNull(schema.document.r2Key),
          ),
        );
      return { id, r2Key: row.r2Key, source: row.source };
    },

    /** Publishes a document. From a meeting's page the meeting is named, and another meeting's document is not found. */
    async publish(actor: Actor, id: string, editionId?: string) {
      const row = await find(eq(schema.document.id, id));
      if (!row || (editionId !== undefined && row.editionId !== editionId))
        throw new NotFoundError();
      assertDocumentWrite(actor, row.editionId);
      assertPublishable(row);
      await db
        .update(schema.document)
        .set({ status: "published" })
        .where(eq(schema.document.id, id));
      return { id };
    },
  };
}
