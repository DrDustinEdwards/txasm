import {
  type AnySQLiteColumn,
  sqliteTable,
  text,
  integer,
  unique,
  index,
} from "drizzle-orm/sqlite-core";
import { pk, createdAt, updatedAt, edition, abstract, user } from "./schema";

// Awards and their recipients. namesakeBio and description are sanitized to em/sup/sub. A recipient's
// editionId is nullable and set null on edition delete, since historical years predate the system. year is
// text because old formats vary ("2025-26", "1971").

export const award = sqliteTable("award", {
  id: pk(),
  slug: text("slug").notNull().unique(), // e.g. "s-e-sulkin-award"
  name: text("name").notNull(),
  namesakeBio: text("namesake_bio"), // sanitized HTML (em/sup/sub)
  description: text("description"), // sanitized HTML (em/sup/sub)
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// A renamed award's old slug, kept so /awards/<old slug> answers a permanent redirect to the award's slug now
// (site-runtime renameRedirect, routes/awards.$slug.tsx), and old links and search results survive a rename. Keyed by
// the old slug and pointing at the award's id, so a second rename needs no rewrite; gone with the award.
export const awardSlugRedirect = sqliteTable("award_slug_redirect", {
  fromSlug: text("from_slug").primaryKey(),
  awardId: text("award_id")
    .notNull()
    .references(() => award.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
});

// People. A person is one human, separate from a login: most people in the branch's history never sign in. Printed
// names stay as text on the record that printed them (an abstract author, an award recipient, an officer row), each
// with a pointer to the person beside it, so a wrong link is undone without losing anything. person_name holds the
// other spellings, normalized for matching; person_email holds every address a person has used (never shown). A merge
// keeps the losing person as a row with merged_into_id set, so it can be split again.
export const person = sqliteTable(
  "person",
  {
    id: pk(),
    displayName: text("display_name").notNull(),
    givenName: text("given_name"),
    familyName: text("family_name"),
    institution: text("institution"), // the most recent printed institution, for the admin to read
    orcid: text("orcid"),
    hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
    mergedIntoId: text("merged_into_id").references((): AnySQLiteColumn => person.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("ix_person_merged_into").on(t.mergedIntoId)],
);

export const personName = sqliteTable(
  "person_name",
  {
    id: pk(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // as written
    normalized: text("normalized").notNull(), // lowercase, no accents, titles or punctuation (normalizeName)
    createdAt: createdAt(),
  },
  (t) => [
    unique("uq_person_name").on(t.personId, t.normalized),
    index("ix_person_name_normalized").on(t.normalized),
  ],
);

export const personEmail = sqliteTable(
  "person_email",
  {
    id: pk(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    email: text("email").notNull().unique(), // lowercased; one address belongs to one person
    verified: integer("verified", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("ix_person_email_person").on(t.personId)],
);

// The branch officers page, one row per person: officers, advisory board, past officers (role = office, the tabs).
// A term runs June to June, so a two-year term spans three calendar years (term_start 2024, term_end 2026).
export const branchOfficer = sqliteTable(
  "branch_officer",
  {
    id: pk(),
    section: text("section", { enum: ["officer", "board", "past"] }).notNull(),
    role: text("role"), // the office; null for the advisory board
    name: text("name"),
    affiliation: text("affiliation"), // institution for board and past rows
    location: text("location"),
    phone: text("phone"),
    email: text("email"),
    term: text("term"), // past rows, the old page's text, e.g. "2024-2025"; shown only when no term_start is set
    termStart: integer("term_start"),
    termEnd: integer("term_end"),
    // The person behind the printed name; null until matched. The name above stays as printed.
    personId: text("person_id").references((): AnySQLiteColumn => person.id, {
      onDelete: "set null",
    }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ix_branch_officer_section").on(t.section, t.sortOrder),
    index("ix_branch_officer_person").on(t.personId),
  ],
);

export const awardRecipient = sqliteTable(
  "award_recipient",
  {
    id: pk(),
    awardId: text("award_id")
      .notNull()
      .references(() => award.id, { onDelete: "cascade" }),
    editionId: text("edition_id").references(() => edition.id, {
      onDelete: "set null",
    }), // null for historical pre-system years
    year: text("year").notNull(), // text; formats vary ("2025-26", "1971")
    category: text("category"),
    placement: text("placement"), // e.g. "1st", "2nd", "3rd"
    personName: text("person_name").notNull(),
    institution: text("institution"),
    mentor: text("mentor"),
    // The people behind the printed names; null until matched. personName and mentor stay as printed.
    personId: text("person_id").references((): AnySQLiteColumn => person.id, {
      onDelete: "set null",
    }),
    // The abstract that won, when the recipient's name matches exactly one author that year; null until linked.
    abstractId: text("abstract_id").references((): AnySQLiteColumn => abstract.id, {
      onDelete: "set null",
    }),
    mentorPersonId: text("mentor_person_id").references((): AnySQLiteColumn => person.id, {
      onDelete: "set null",
    }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ix_award_recipient_person_id").on(t.personId),
    index("ix_award_recipient_mentor_person").on(t.mentorPersonId),
    index("ix_award_recipient_abstract").on(t.abstractId),
    index("ix_award_recipient_award").on(t.awardId),
    index("ix_award_recipient_edition").on(t.editionId),
    index("ix_award_recipient_person").on(t.personName),
    index("ix_award_recipient_institution").on(t.institution),
    index("ix_award_recipient_mentor").on(t.mentor),
    index("ix_award_recipient_year").on(t.year),
  ],
);

// An abstract author, as printed in the book; person_id points at the human once matched.
export const author = sqliteTable(
  "author",
  {
    id: pk(),
    abstractId: text("abstract_id")
      .notNull()
      .references(() => abstract.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id), // null if co-author has no account
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    email: text("email"),
    ordinal: integer("ordinal").notNull(), // display order on the abstract
    isPresenting: integer("is_presenting", { mode: "boolean" }).notNull().default(false),
    isCorresponding: integer("is_corresponding", { mode: "boolean" }).notNull().default(false),
    // The person behind the printed name; null until matched. firstName and lastName stay as printed.
    personId: text("person_id").references((): AnySQLiteColumn => person.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (t) => [
    index("ix_author_abstract").on(t.abstractId),
    index("ix_author_user").on(t.userId),
    index("ix_author_person").on(t.personId),
  ],
);
