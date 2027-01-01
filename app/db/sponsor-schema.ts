import { type AnySQLiteColumn, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createdAt, edition, pk, updatedAt } from "./schema";
import { person } from "./people-schema";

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

// Invited speakers (keynotes and award lectures a program item can point to), per edition. Bios are
// sanitized to em/sup/sub.
export const invitedSpeaker = sqliteTable(
  "invited_speaker",
  {
    id: pk(),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // The person behind the name, as on meeting_role: their record reads the speaker from this row.
    personId: text("person_id").references((): AnySQLiteColumn => person.id, {
      onDelete: "set null",
    }),
    affiliation: text("affiliation"),
    role: text("role", {
      enum: ["keynote", "goldschmidt_lecture", "award_lecture", "career", "other"],
    }),
    talkTitle: text("talk_title"),
    bio: text("bio"), // sanitized HTML (em/sup/sub)
    // Null for a speaker nobody tracked. An invited or declined one is on no public program, and in no program PDF made since.
    invitation: text("invitation", { enum: ["invited", "confirmed", "declined"] }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_invited_speaker_edition").on(t.editionId)],
);
