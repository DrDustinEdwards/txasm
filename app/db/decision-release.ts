import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { abstract, edition, user } from "./schema";

// A decision with no row here is staged: hidden from its author, and the abstract's status has not moved.
export const decisionRelease = sqliteTable(
  "decision_release",
  {
    abstractId: text("abstract_id")
      .primaryKey()
      .references(() => abstract.id, { onDelete: "cascade" }),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    releasedById: text("released_by_id")
      .notNull()
      .references(() => user.id),
    releasedAt: integer("released_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("ix_decision_release_edition").on(t.editionId)],
);
