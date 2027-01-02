import {
  type AnySQLiteColumn,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { createdAt, edition, pk, tsMs, updatedAt } from "./schema";
import { person } from "./people-schema";
import { registration } from "./registration-schema";

// Who served at a meeting: a record of service, apart from role_grant (what an account may do). The name and
// institution stay as printed; person_id points at the human once an email or a name match finds them.
export const meetingRole = sqliteTable(
  "meeting_role",
  {
    id: pk(),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    role: text("role", {
      enum: [
        "organizer",
        "local_host",
        "program_chair",
        "reviewer",
        "judge",
        "moderator",
        "speaker",
      ],
    }).notNull(),
    personId: text("person_id").references((): AnySQLiteColumn => person.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    institution: text("institution"),
    note: text("note"), // a session title, say
    email: text("email"), // lowercased; never shown publicly
    // The account the admin's "access on" granted this row's role to, so "off" revokes from that account even if
    // the email was edited since. Null while access is off. Plain text, not a foreign key: it is only ever a user id.
    grantedUserId: text("granted_user_id"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ix_meeting_role_edition").on(t.editionId, t.sortOrder),
    index("ix_meeting_role_person").on(t.personId),
  ],
);

// Membership as dated rows, of three kinds. A registration that is active and paid (or no charge) writes one;
// registration_id is unique, so writing a registration's row again updates it and never adds a second. Dues will write
// another. A "list" row is one line of the branch's own membership list (Dustin, 2026-12-10: "use that list as the
// membership list"), staged by an operator with the SQL scripts/member-list-sql.ts writes and loaded by the Members page
// (data-access/member-list.ts): it runs from the day the list was received for a year, and has no person until it is
// loaded. Only a list row has the columns from batch down. email_added and person_created record what the load made,
// so the undo removes only that. The id and the time have SQL defaults, so a plain INSERT of the other columns is enough.
//
// A deleted person takes their registration and dues rows with them and leaves their list lines waiting: the foreign key
// sets person_id null, and the trigger person_membership_del (drizzle/0117) deletes the other rows first. A database
// trigger also holds that every row but a list one has a person (data-access/constraints.ts).
export const membership = sqliteTable(
  "membership",
  {
    id: pk().default(sql`(lower(hex(randomblob(16))))`),
    personId: text("person_id").references((): AnySQLiteColumn => person.id, {
      onDelete: "set null",
    }),
    kind: text("kind", { enum: ["registration", "dues", "list"] }).notNull(),
    editionId: text("edition_id").references(() => edition.id, { onDelete: "set null" }),
    startsAt: tsMs("starts_at").notNull(),
    endsAt: tsMs("ends_at").notNull(),
    registrationId: text("registration_id")
      .unique()
      .references((): AnySQLiteColumn => registration.id, { onDelete: "cascade" }),
    batch: text("batch"), // names one list: the day it was received, "2026-12-10"
    givenName: text("given_name"),
    familyName: text("family_name"),
    email: text("email"), // lowercased
    category: text("category"), // the list's own words for the membership: "Student", "Full Membership"
    affiliation: text("affiliation"),
    emailAdded: integer("email_added", { mode: "boolean" }).notNull().default(false),
    personCreated: integer("person_created", { mode: "boolean" }).notNull().default(false),
    // The join on Names to Review added the line's spelling to its person (a middle initial apart): undoing the join
    // takes the spelling off again.
    spellingAdded: integer("spelling_added", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt().default(sql`(CAST(strftime('%s','now') AS INTEGER) * 1000)`),
  },
  (t) => [
    index("ix_membership_person").on(t.personId),
    index("ix_membership_ends").on(t.endsAt),
    // Staging the same list twice adds nothing. Rows of the other kinds have neither, and SQLite keeps NULLs apart.
    uniqueIndex("uq_membership_list").on(t.batch, t.email),
  ],
);
