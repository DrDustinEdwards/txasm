import { check, index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { abstract, createdAt, edition, pk, tsMs, updatedAt, user } from "./schema";

// Decisions, one per abstract; presentation_type only on accept, decision_message stored sanitized.

export const decision = sqliteTable(
  "decision",
  {
    id: pk(),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    abstractId: text("abstract_id")
      .notNull()
      .references(() => abstract.id, { onDelete: "cascade" }),
    outcome: text("outcome", {
      enum: ["accept", "reject", "revise"],
    }).notNull(),
    presentationType: text("presentation_type", {
      enum: ["oral", "poster"],
    }), // set only when outcome is accept
    decisionMessage: text("decision_message"), // optional note to the author, sanitized
    decidedById: text("decided_by_id")
      .notNull()
      .references(() => user.id),
    decidedAt: integer("decided_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    notifyState: text("notify_state", {
      enum: ["none", "in_app", "emailed"],
    })
      .notNull()
      .default("none"),
    notifiedAt: tsMs("notified_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("uq_decision_abstract").on(t.abstractId),
    index("ix_decision_edition").on(t.editionId),
    check(
      "ck_decision_presentation",
      sql`(${t.outcome} = 'accept') = (${t.presentationType} IS NOT NULL)`,
    ),
  ],
);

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
