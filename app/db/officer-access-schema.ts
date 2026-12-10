import { index, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { createdAt, pk, updatedAt, user } from "./schema";
import { branchOfficer } from "./people-schema";

// A current officer's way into the admin area (app/lib/data-access/officer-access.ts). The row hangs off the officer's
// line on the Branch Officers page, so it counts only while that line is a current officer and goes with the line.
// `areas` is the list an admin ticked, comma separated (OFFICER_AREAS in data-access/core.ts); the code reads past any
// word it does not know.
export const officerAccess = sqliteTable(
  "officer_access",
  {
    id: pk(),
    officerId: text("officer_id")
      .notNull()
      .references(() => branchOfficer.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    areas: text("areas").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("uq_officer_access_officer").on(t.officerId),
    index("ix_officer_access_user").on(t.userId),
  ],
);
