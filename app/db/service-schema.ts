import { type AnySQLiteColumn, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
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

// Membership as dated rows. A registration that is active and paid (or no charge) writes one; dues will write the
// other kind. registration_id is unique, so writing a registration's row again updates it and never adds a second.
export const membership = sqliteTable(
  "membership",
  {
    id: pk(),
    personId: text("person_id")
      .notNull()
      .references((): AnySQLiteColumn => person.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["registration", "dues"] }).notNull(),
    editionId: text("edition_id").references(() => edition.id, { onDelete: "set null" }),
    startsAt: tsMs("starts_at").notNull(),
    endsAt: tsMs("ends_at").notNull(),
    registrationId: text("registration_id")
      .unique()
      .references((): AnySQLiteColumn => registration.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [index("ix_membership_person").on(t.personId), index("ix_membership_ends").on(t.endsAt)],
);
