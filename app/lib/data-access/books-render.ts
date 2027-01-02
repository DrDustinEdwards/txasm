import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import {
  type BookRenderData,
  type BookRenderEntry,
  type BookRenderIndexEntry,
  type BookRenderSection,
  bookSectionCodeRange,
  findBook,
  loadEntryAbstracts,
  recomputeBookCodes,
} from "./book-model";
import { type Actor, type DB, ForbiddenError, isChair, NotFoundError } from "./core";

// The data the abstract book is rendered from: its sections, entries and author index, as printed.
export function createBookRender(db: DB) {
  return {
    async renderData(actor: Actor, editionId: string): Promise<BookRenderData> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const book = await findBook(db, editionId);
      if (!book) throw new NotFoundError("no book for this meeting");
      // A draft's codes follow the abstracts still accepted, so a withdrawn one leaves no gap in the printed numbers (a published book's codes stay frozen).
      if (book.status === "draft") await recomputeBookCodes(db, book.id);
      const ed = (
        await db
          .select({
            name: schema.edition.name,
            season: schema.edition.season,
            year: schema.edition.year,
            meetingStartsAt: schema.edition.meetingStartsAt,
            meetingEndsAt: schema.edition.meetingEndsAt,
            venueName: schema.edition.venueName,
            city: schema.edition.city,
          })
          .from(schema.edition)
          .where(eq(schema.edition.id, editionId))
          .limit(1)
      )[0];

      const sections = await db
        .select()
        .from(schema.bookSection)
        .where(eq(schema.bookSection.bookId, book.id))
        .orderBy(schema.bookSection.sortOrder);
      const allEntries = await db
        .select()
        .from(schema.bookEntry)
        .where(eq(schema.bookEntry.bookId, book.id))
        .orderBy(schema.bookEntry.sortOrder);
      const included = allEntries.filter((e) => e.included);

      const { absById, parts } = await loadEntryAbstracts(db, included);
      // An abstract withdrawn or un-decided after the book was generated is no longer accepted, so it is not printed
      // (the public program leaves it out the same way).
      const entries = included.filter((e) => absById.get(e.abstractId)?.status === "accepted");

      const bySection = new Map<string, typeof entries>();
      for (const e of entries) {
        const list = bySection.get(e.sectionId) ?? [];
        list.push(e);
        bySection.set(e.sectionId, list);
      }

      const renderSections: BookRenderSection[] = [];
      for (const section of sections) {
        const sectionEntries = (bySection.get(section.id) ?? []).sort(
          (a, b) => a.sortOrder - b.sortOrder,
        );
        if (sectionEntries.length === 0) continue;
        const renderEntries: BookRenderEntry[] = sectionEntries.map((e) => {
          const abs = absById.get(e.abstractId);
          const meta = parts.get(e.abstractId);
          return {
            code: e.code,
            title: abs?.title ?? "",
            background: abs?.background ?? null,
            methods: abs?.methods ?? null,
            results: abs?.results ?? null,
            conclusions: abs?.conclusions ?? null,
            bodyText: abs?.bodyText ?? null,
            presentationType: meta?.presentationType ?? null,
            authors: meta?.authors ?? [],
            affiliations: meta?.affiliations ?? [],
          };
        });
        renderSections.push({
          id: section.id,
          title: section.title,
          codeRange: bookSectionCodeRange(sectionEntries.map((e) => e.code)),
          entries: renderEntries,
        });
      }

      // All-authors index: each author to the codes they appear in, alphabetical
      // by last name. Built from arrangement data (codes), not pagination.
      const indexByKey = new Map<
        string,
        { name: string; lastName: string; firstName: string; codes: string[] }
      >();
      for (const section of renderSections) {
        for (const entry of section.entries) {
          if (!entry.code) continue;
          for (const author of entry.authors) {
            const first = author.firstName.trim();
            const last = author.lastName.trim();
            if (!first && !last) continue;
            const key = `${last.toLowerCase()} ${first.toLowerCase()}`;
            const existingEntry = indexByKey.get(key) ?? {
              name: `${first} ${last}`.trim(),
              lastName: last,
              firstName: first,
              codes: [] as string[],
            };
            if (!existingEntry.codes.includes(entry.code)) {
              existingEntry.codes.push(entry.code);
            }
            indexByKey.set(key, existingEntry);
          }
        }
      }
      const authorIndex: BookRenderIndexEntry[] = [...indexByKey.values()]
        .sort(
          (a, b) =>
            a.lastName.localeCompare(b.lastName, "en", { sensitivity: "base" }) ||
            a.firstName.localeCompare(b.firstName, "en", { sensitivity: "base" }),
        )
        .map((entry) => ({ name: entry.name, codes: entry.codes }));

      return {
        edition: {
          name: ed?.name ?? "",
          season: ed?.season ?? "spring",
          year: ed?.year ?? 0,
          meetingStartsAt: ed?.meetingStartsAt ?? null,
          meetingEndsAt: ed?.meetingEndsAt ?? null,
          venueName: ed?.venueName ?? null,
          city: ed?.city ?? null,
        },
        status: book.status,
        sections: renderSections,
        authorIndex,
        entryCount: entries.length,
      };
    },
  };
}
