import { and, eq } from "drizzle-orm";
import { chunked, rowsPerInsert, runBatch } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { richTextPlain } from "capsomer/behavior/rich-text-field";
import { ABSTRACT_LEVELS, type AbstractFormat, type AbstractLevel } from "../vocab";
import {
  assembleBookAbstracts,
  type BookArrangementInput,
  bookSectionLabel,
  bookStillDraft,
  findBook,
  type BookView,
  loadBookView,
  recomputeBookCodes,
  abstractCodeWrites,
} from "./book-model";
import { createBookRender } from "./books-render";
import {
  type Actor,
  type DB,
  ForbiddenError,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";

export function createBooks(db: DB) {
  return {
    // A published book is not clobbered; the chair reopens it first.
    async generate(actor: Actor, editionId: string): Promise<BookView> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const ed = (
        await db
          .select({ id: schema.edition.id })
          .from(schema.edition)
          .where(eq(schema.edition.id, editionId))
          .limit(1)
      )[0];
      if (!ed) throw new NotFoundError("meeting not found");

      const existing = await findBook(db, editionId);
      if (existing && existing.status === "published") {
        throw new ValidationError("This book is published. Reopen it to edit before regenerating.");
      }

      const absRows = await db
        .select({
          id: schema.abstract.id,
          title: schema.abstract.title,
          level: schema.abstract.level,
          format: schema.abstract.format,
          categoryId: schema.abstract.categoryId,
        })
        .from(schema.abstract)
        .where(
          and(eq(schema.abstract.editionId, editionId), eq(schema.abstract.status, "accepted")),
        );

      const parts = await assembleBookAbstracts(
        db,
        absRows.map((a) => a.id),
      );
      const categoryRows = await db
        .select()
        .from(schema.abstractCategory)
        .where(eq(schema.abstractCategory.editionId, editionId));
      const categoryById = new Map(categoryRows.map((c) => [c.id, c]));

      type Row = (typeof absRows)[number];
      const effFormat = (row: Row): AbstractFormat | null =>
        parts.get(row.id)?.presentationType ?? row.format ?? null;
      const presenter = (row: Row) => {
        const authors = parts.get(row.id)?.authors ?? [];
        return authors.find((a) => a.isPresenting) ?? authors[0] ?? null;
      };

      // Bucket accepted abstracts by (level, effective format, category).
      const buckets = new Map<
        string,
        {
          level: AbstractLevel | null;
          format: AbstractFormat | null;
          categoryId: string | null;
          rows: Row[];
        }
      >();
      for (const row of absRows) {
        const format = effFormat(row);
        const key = `${row.level ?? ""}|${format ?? ""}|${row.categoryId ?? ""}`;
        const bucket = buckets.get(key) ?? {
          level: row.level,
          format,
          categoryId: row.categoryId ?? null,
          rows: [],
        };
        bucket.rows.push(row);
        buckets.set(key, bucket);
      }

      const levelIndex = (l: AbstractLevel | null) =>
        l === null ? ABSTRACT_LEVELS.length : ABSTRACT_LEVELS.indexOf(l);
      const formatIndex = (f: AbstractFormat | null) => (f === "poster" ? 0 : f === "oral" ? 1 : 2);
      const categoryIndex = (id: string | null) =>
        id === null ? Number.MAX_SAFE_INTEGER : (categoryById.get(id)?.sortOrder ?? 0);
      const catName = (id: string | null) => (id ? (categoryById.get(id)?.name ?? null) : null);

      const orderedBuckets = [...buckets.values()].sort(
        (a, b) =>
          levelIndex(a.level) - levelIndex(b.level) ||
          formatIndex(a.format) - formatIndex(b.format) ||
          categoryIndex(a.categoryId) - categoryIndex(b.categoryId) ||
          bookSectionLabel(a.level, a.format, catName(a.categoryId)).localeCompare(
            bookSectionLabel(b.level, b.format, catName(b.categoryId)),
            "en",
            { sensitivity: "base" },
          ),
      );

      // Starting order within a section: presenting author last name, then first
      // name, then title.
      for (const bucket of orderedBuckets) {
        bucket.rows.sort((x, y) => {
          const px = presenter(x);
          const py = presenter(y);
          return (
            (px?.lastName ?? "").localeCompare(py?.lastName ?? "", "en", {
              sensitivity: "base",
            }) ||
            (px?.firstName ?? "").localeCompare(py?.firstName ?? "", "en", {
              sensitivity: "base",
            }) ||
            richTextPlain(x.title).localeCompare(richTextPlain(y.title), "en", {
              sensitivity: "base",
            })
          );
        });
      }

      const bookId = existing?.id ?? crypto.randomUUID();
      const sectionRows = orderedBuckets.map((bucket, i) => ({
        id: crypto.randomUUID(),
        bookId,
        title: bookSectionLabel(bucket.level, bucket.format, catName(bucket.categoryId)),
        sortOrder: i,
      }));
      const entryRows = orderedBuckets.flatMap((bucket, si) =>
        bucket.rows.map((row, j) => ({
          id: crypto.randomUUID(),
          bookId,
          sectionId: sectionRows[si].id,
          abstractId: row.id,
          sortOrder: j,
          code: null as string | null,
          included: true,
        })),
      );

      // Regenerate replaces a draft arrangement (deleting sections cascades to their entries). The whole rewrite is one
      // batch, so a failure leaves the old arrangement. A row binds one parameter per column (timestamps included), so
      // each insert stays under D1's limit of 100.
      await runBatch(db, [
        ...(existing
          ? [
              db
                .delete(schema.bookSection)
                .where(and(eq(schema.bookSection.bookId, bookId), bookStillDraft(bookId))),
              db
                .update(schema.abstractBook)
                .set({ status: "draft", generatedById: actor.userId, updatedAt: new Date() })
                .where(eq(schema.abstractBook.id, bookId)),
            ]
          : [
              db.insert(schema.abstractBook).values({
                id: bookId,
                editionId,
                status: "draft",
                generatedById: actor.userId,
              }),
            ]),
        ...chunked(sectionRows, rowsPerInsert(9)).map((rows) =>
          db.insert(schema.bookSection).values(rows),
        ),
        ...chunked(entryRows, rowsPerInsert(9)).map((rows) =>
          db.insert(schema.bookEntry).values(rows),
        ),
      ]);
      await recomputeBookCodes(db, bookId);

      const view = await loadBookView(db, editionId);
      if (!view) throw new NotFoundError("book not found after generate");
      return view;
    },

    async get(actor: Actor, editionId: string): Promise<BookView | null> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      return loadBookView(db, editionId);
    },

    async reorder(
      actor: Actor,
      editionId: string,
      arrangement: BookArrangementInput,
    ): Promise<BookView> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const book = await findBook(db, editionId);
      if (!book) throw new NotFoundError("no book for this meeting");
      if (book.status === "published") {
        throw new ValidationError("Reopen the book before editing.");
      }

      const sectionRows = await db
        .select({ id: schema.bookSection.id })
        .from(schema.bookSection)
        .where(eq(schema.bookSection.bookId, book.id));
      const validSections = new Set(sectionRows.map((s) => s.id));
      const entryRows = await db
        .select({ id: schema.bookEntry.id })
        .from(schema.bookEntry)
        .where(eq(schema.bookEntry.bookId, book.id));
      const validEntries = new Set(entryRows.map((e) => e.id));

      const placements: Array<{
        entryId: string;
        sectionId: string;
        sortOrder: number;
      }> = [];
      const seen = new Set<string>();
      for (const section of arrangement.sections) {
        if (!validSections.has(section.sectionId)) {
          throw new ValidationError("unknown section in arrangement");
        }
        // A section named twice would number its two halves over each other.
        if (arrangement.sections.filter((s) => s.sectionId === section.sectionId).length > 1) {
          throw new ValidationError("duplicate section in arrangement");
        }
        section.entryIds.forEach((entryId, i) => {
          if (!validEntries.has(entryId)) {
            throw new ValidationError("unknown entry in arrangement");
          }
          if (seen.has(entryId)) {
            throw new ValidationError("duplicate entry in arrangement");
          }
          seen.add(entryId);
          placements.push({ entryId, sectionId: section.sectionId, sortOrder: i });
        });
      }
      if (seen.size !== validEntries.size) {
        throw new ValidationError("arrangement must include every entry once");
      }

      await runBatch(
        db,
        placements.map((p) =>
          db
            .update(schema.bookEntry)
            .set({ sectionId: p.sectionId, sortOrder: p.sortOrder, updatedAt: new Date() })
            // Asked again in each write: a publish that landed after the check above keeps its arrangement.
            .where(and(eq(schema.bookEntry.id, p.entryId), bookStillDraft(book.id))),
        ),
      );
      await recomputeBookCodes(db, book.id);

      const view = await loadBookView(db, editionId);
      if (!view) throw new NotFoundError("book not found");
      return view;
    },

    async setIncluded(
      actor: Actor,
      editionId: string,
      entryId: string,
      included: boolean,
    ): Promise<BookView> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const book = await findBook(db, editionId);
      if (!book) throw new NotFoundError("no book for this meeting");
      if (book.status === "published") {
        throw new ValidationError("Reopen the book before editing.");
      }
      const entry = (
        await db
          .select({ id: schema.bookEntry.id })
          .from(schema.bookEntry)
          .where(and(eq(schema.bookEntry.id, entryId), eq(schema.bookEntry.bookId, book.id)))
          .limit(1)
      )[0];
      if (!entry) throw new NotFoundError("entry not found");

      await db
        .update(schema.bookEntry)
        .set({ included, updatedAt: new Date() })
        .where(and(eq(schema.bookEntry.id, entryId), bookStillDraft(book.id)));
      await recomputeBookCodes(db, book.id);

      const view = await loadBookView(db, editionId);
      if (!view) throw new NotFoundError("book not found");
      return view;
    },

    // What the book renders from, for the chair's preview and the publish (books-render.ts).
    ...createBookRender(db),

    // Freeze the book's arrangement and codes. Its text stays live (renderData); the PDF made from it is what is kept.
    async publish(actor: Actor, editionId: string): Promise<void> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const book = await findBook(db, editionId);
      if (!book) throw new NotFoundError("no book for this meeting");
      if (book.status === "published") throw new ValidationError("This book is already published.");
      const view = await loadBookView(db, editionId);
      if (view && view.missingCount > 0) {
        throw new ValidationError(
          `${view.missingCount} accepted abstract${view.missingCount === 1 ? " is" : "s are"} not in this book. Regenerate the book (it resets the arrangement) before publishing.`,
        );
      }
      // The codes follow the abstracts still accepted, so a withdrawn one leaves no gap in the numbers.
      await recomputeBookCodes(db, book.id);
      const now = new Date();
      // The book and the codes on its abstracts change together: a published book whose codes no page shows cannot be left.
      await runBatch(db, [
        db
          .update(schema.abstractBook)
          .set({
            status: "published",
            publishedAt: now,
            generatedById: actor.userId,
            updatedAt: now,
          })
          .where(eq(schema.abstractBook.id, book.id)),
        ...(await abstractCodeWrites(db, book.id, true)),
      ]);
    },

    async reopen(actor: Actor, editionId: string): Promise<BookView> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const book = await findBook(db, editionId);
      if (!book) throw new NotFoundError("no book for this meeting");
      await runBatch(db, [
        db
          .update(schema.abstractBook)
          .set({ status: "draft", updatedAt: new Date() })
          .where(eq(schema.abstractBook.id, book.id)),
        ...(await abstractCodeWrites(db, book.id, false)),
      ]);
      const view = await loadBookView(db, editionId);
      if (!view) throw new NotFoundError("book not found");
      return view;
    },
  };
}
