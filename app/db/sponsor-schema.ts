import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createdAt, edition, pk, updatedAt } from "./schema";

// A meeting's sponsors, as its public page lists them.
export const sponsor = sqliteTable(
  "sponsor",
  {
    id: pk(),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tier: text("tier"), // e.g. "Gold", free text per meeting
    url: text("url"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_sponsor_edition").on(t.editionId)],
);
