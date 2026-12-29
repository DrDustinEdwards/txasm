import { isUniqueViolation } from "@dustinedwards/site-runtime/d1";
import { and, eq } from "drizzle-orm";
import { type GeneratedRecord, mayStart } from "capsomer/behavior/generated-file";
import * as schema from "../../db/schema";
import { type Season } from "../vocab";
import { DOCUMENT_CATEGORIES, type DocumentCategory } from "../document-vocab";
import {
  type Actor,
  type DB,
  ForbiddenError,
  can,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";

// The program and abstract book PDFs a meeting's chair generates: who may write one, what it is named, and the record of
// each run (documents.ts holds the rest of a document).

/** The claim a run made still holds the row: nothing has written it since (every write moves updatedAt). */
const stillClaimed = (claimedAt?: Date) =>
  claimedAt ? eq(schema.document.updatedAt, claimedAt) : undefined;

export function assertDocumentCategory(value: string): DocumentCategory {
  if (!DOCUMENT_CATEGORIES.includes(value as DocumentCategory)) {
    throw new ValidationError("Choose a valid document category.");
  }
  return value as DocumentCategory;
}

// Writes to a document are allowed for a platform admin, or a chair of the
// meeting the document belongs to. A document with no meeting (a newsletter) is
// admin-only.
export function assertDocumentWrite(actor: Actor, editionId: string | null): void {
  if (can(actor, "content")) return;
  if (editionId && isChair(actor, editionId)) return;
  throw new ForbiddenError();
}

// Deterministic slug/title/front matter for a generated document, one per
// category per edition. The edition slug keeps the archive URL readable.
export function generatedDocMeta(
  category: DocumentCategory,
  ed: { slug: string; name: string; year: number; season: Season },
): { slug: string; title: string; year: number; season: Season } {
  const isBook = category === "abstract_book";
  return {
    slug: `${ed.slug}-${isBook ? "abstract-book" : "program"}`,
    title: `${ed.name} ${isBook ? "Abstract Book" : "Program"}`,
    year: ed.year,
    season: ed.season,
  };
}

const alreadyGenerating = () =>
  new ValidationError(
    "A document is already being generated for this meeting. Give it a minute, then refresh.",
  );

async function findGeneratedDoc(db: DB, editionId: string, category: DocumentCategory) {
  return db.query.document.findFirst({
    where: and(
      eq(schema.document.editionId, editionId),
      eq(schema.document.category, category),
      eq(schema.document.source, "generated"),
    ),
  });
}

export function createDocumentGeneration(db: DB) {
  return {
    async getGeneratedForEdition(actor: Actor, editionId: string, category: DocumentCategory) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const row = await findGeneratedDoc(db, editionId, category);
      if (!row) return null;
      return {
        id: row.id,
        status: row.status,
        genStatus: row.genStatus,
        r2Key: row.r2Key,
        fileName: row.fileName,
        abstractCount: row.abstractCount,
        generatedAt: row.generatedAt,
        updatedAt: row.updatedAt,
        // What Capsomer's generated-file panel reads. A run's start is the row's
        // updatedAt; the file is offered only when ready, since the download
        // routes serve a ready file only.
        record: {
          status: row.genStatus,
          startedAt: row.updatedAt,
          generatedAt: row.genStatus === "ready" ? row.generatedAt : null,
        } satisfies GeneratedRecord,
      };
    },

    // Mark a generated document generating before the Browser Rendering call
    // (which happens in the route where env.BROWSER is in scope). Rejects a
    // second concurrent run: if the row is already generating and was set
    // recently, the caller should wait. A stale generating row (from a crashed
    // run) is allowed to restart. The previous r2Key is kept so an existing PDF
    // stays downloadable until the new one is ready.
    async recordGenerating(actor: Actor, input: { editionId: string; category: DocumentCategory }) {
      const { editionId } = input;
      const category = assertDocumentCategory(input.category);
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const ed = await db.query.edition.findFirst({
        where: eq(schema.edition.id, editionId),
      });
      if (!ed) throw new NotFoundError("meeting not found");

      const existing = await findGeneratedDoc(db, editionId, category);
      // Capsomer's generated-file lock: a run marked generating holds it for 5
      // minutes from its start (updatedAt), after which it is taken to have died.
      if (
        existing?.genStatus === "generating" &&
        !mayStart({ status: "generating", startedAt: existing.updatedAt })
      ) {
        throw alreadyGenerating();
      }
      if (existing) {
        // The claim is one statement: it holds only while the row is as it was read, so of two chairs who start
        // together only one gets it.
        const claimed = await db
          .update(schema.document)
          .set({ genStatus: "generating", generatedById: actor.userId })
          .where(
            and(
              eq(schema.document.id, existing.id),
              eq(schema.document.updatedAt, existing.updatedAt),
            ),
          )
          .returning({ id: schema.document.id, claimedAt: schema.document.updatedAt });
        if (claimed.length === 0) throw alreadyGenerating();
        return claimed[0];
      }
      const meta = generatedDocMeta(category, ed);
      try {
        const [created] = await db
          .insert(schema.document)
          .values({
            category,
            source: "generated",
            status: "draft",
            title: meta.title,
            slug: meta.slug,
            year: meta.year,
            season: meta.season,
            editionId,
            genStatus: "generating",
            generatedById: actor.userId,
          })
          .returning();
        return { id: created.id, claimedAt: created.updatedAt };
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // The slug is taken: by the other of two first runs together, or by another document, which is named.
        if (await findGeneratedDoc(db, editionId, category)) throw alreadyGenerating();
        const holder = await db.query.document.findFirst({
          where: eq(schema.document.slug, meta.slug),
        });
        throw new ValidationError(
          `The document "${holder?.title ?? meta.slug}" already has the web address this one needs. Change its slug on the Documents page, then try again.`,
        );
      }
    },

    // Mark a generated document ready after its PDF is stored in R2. Keeps the
    // draft/published status untouched, so a regenerate of a published document
    // stays published. With `claimedAt` (the time recordGenerating gave), it writes only while that claim still holds
    // the row: a run that outlived its five minutes and was started again does not write over the newer run.
    async recordReady(
      actor: Actor,
      id: string,
      input: { r2Key: string; fileName: string; abstractCount?: number },
      claimedAt?: Date,
    ) {
      const row = await db.query.document.findFirst({
        where: eq(schema.document.id, id),
      });
      if (!row) throw new NotFoundError();
      assertDocumentWrite(actor, row.editionId);
      const written = await db
        .update(schema.document)
        .set({
          genStatus: "ready",
          r2Key: input.r2Key,
          fileName: input.fileName,
          abstractCount: input.abstractCount ?? null,
          generatedById: actor.userId,
          // The file kept from an earlier run is not new: its time stays.
          ...(input.r2Key === row.r2Key && row.generatedAt ? {} : { generatedAt: new Date() }),
        })
        .where(and(eq(schema.document.id, id), stillClaimed(claimedAt)))
        .returning({ id: schema.document.id });
      if (written.length === 0) throw new ValidationError("A newer run replaced this one.");
      return { id };
    },

    async recordFailed(actor: Actor, id: string, claimedAt?: Date) {
      const row = await db.query.document.findFirst({
        where: eq(schema.document.id, id),
      });
      if (!row) return { id: null };
      assertDocumentWrite(actor, row.editionId);
      await db
        .update(schema.document)
        .set({ genStatus: "failed" })
        .where(and(eq(schema.document.id, id), stillClaimed(claimedAt)));
      return { id };
    },
  };
}
