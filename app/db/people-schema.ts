import {
  type AnySQLiteColumn,
  sqliteTable,
  text,
  integer,
  unique,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { pk, createdAt, updatedAt, tsMs, edition, abstract, user } from "./schema";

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
  // A student award (the presentation awards): its winners are students, who get no public profile page.
  forStudents: integer("for_students", { mode: "boolean" }).notNull().default(false),
  // Which presentations compete for it, and the category line its certificate prints. Null reads them from the
  // description (app/lib/award-competition.ts).
  competitionLevel: text("competition_level", { enum: ["undergraduate", "graduate"] }),
  competitionFormat: text("competition_format", { enum: ["oral", "poster"] }),
  categoryLine: text("category_line"),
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
    // slug and hidden belonged to the public pages at /people/<slug>. Those pages are gone (Dustin, 2026-12-09: no pages
    // for individuals; a person sees their own record on My Record), so nothing reads them; they go at the next rebuild
    // of this table.
    slug: text("slug"),
    hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
    mergedIntoId: text("merged_into_id").references((): AnySQLiteColumn => person.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ix_person_merged_into").on(t.mergedIntoId),
    uniqueIndex("uq_person_slug").on(t.slug),
  ],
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

// A school a person is or was at, beside the one on their record: any number, current or past, as with ORCID's
// affiliations. No end year means they are there now. Matching reads all of them (people-match.ts), so a name printed
// at an old or a second school finds the same person, and the My Record page lists them.
export const personInstitution = sqliteTable(
  "person_institution",
  {
    id: pk(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    institution: text("institution").notNull(),
    fromYear: integer("from_year"),
    toYear: integer("to_year"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("uq_person_institution").on(t.personId, t.institution),
    index("ix_person_institution_person").on(t.personId),
  ],
);

// Where an address came from. "record" is an address typed on an officer, author or role row; "account" is one the person
// proved, by signing in with it or by the confirm link; "imported" is one from an outside list (contact_import below),
// which never signs anyone in until it is verified.
export const PERSON_EMAIL_SOURCES = ["record", "account", "imported"] as const;
export type PersonEmailSource = (typeof PERSON_EMAIL_SOURCES)[number];

export const personEmail = sqliteTable(
  "person_email",
  {
    id: pk(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    email: text("email").notNull().unique(), // lowercased; one address belongs to one person
    verified: integer("verified", { mode: "boolean" }).notNull().default(false),
    source: text("source", { enum: PERSON_EMAIL_SOURCES }).notNull().default("record"),
    // The start of the last meeting the address was used for (an outside list's rows name the meeting); null when unknown.
    lastUsedAt: tsMs("last_used_at"),
    // The address the person wants mail at; at most one per person (the data layer keeps it so).
    preferred: integer("preferred", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("ix_person_email_person").on(t.personId)],
);

// A one-time link that proves an address belongs to the person who added it on /account. Only the hash of the token is
// kept, so a copy of the table cannot confirm an address; a token works once and for 24 hours.
export const personEmailToken = sqliteTable(
  "person_email_token",
  {
    id: pk(),
    personEmailId: text("person_email_id")
      .notNull()
      .references(() => personEmail.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: tsMs("expires_at").notNull(),
    usedAt: tsMs("used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("ix_person_email_token_email").on(t.personEmailId)],
);

// Contact addresses from an outside list (an Oxford Abstracts export, say), staged by an operator with SQL and attached to
// people by the admin's "Attach Imported Addresses" (data-access/people-import.ts). The ids and the time have SQL defaults,
// so a plain INSERT of the other columns is enough. A staged row is never shown and nothing signs in with it.
export const contactImport = sqliteTable(
  "contact_import",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    batch: text("batch").notNull(), // names one load, so a re-load can be told from the last
    eventLabel: text("event_label").notNull(), // the meeting as the outside list names it
    editionId: text("edition_id").references(() => edition.id, { onDelete: "set null" }),
    submissionRef: text("submission_ref"), // the outside list's id for the submission
    role: text("role", { enum: ["submitter", "presenting", "coauthor"] }).notNull(),
    givenName: text("given_name").notNull(),
    familyName: text("family_name").notNull(),
    email: text("email").notNull(),
    institution: text("institution"),
    abstractTitle: text("abstract_title").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(CAST(strftime('%s','now') AS INTEGER) * 1000)`),
  },
  (t) => [
    index("ix_contact_import_batch").on(t.batch),
    index("ix_contact_import_edition").on(t.editionId),
  ],
);

// The branch's own membership list (Dustin, 2026-12-10: "use that list as the membership list"), one row for each line of
// it, staged by an operator with the SQL scripts/member-list-sql.ts writes and loaded by the Members page
// (data-access/member-list.ts). A loaded row is a membership: person_id is the person the line was matched to, starts_at
// the day the list was received and ends_at a year later, the length a registration gives. The list carries no dates of
// its own. It is not a membership row: that table's kind trigger (0061) admits only registration and dues, and widening
// it means dropping a trigger, which is a contract migration. email_added and person_created record what the load made,
// so the undo removes only that. The id and the time have SQL defaults, so a plain INSERT of the other columns is enough.
export const memberListEntry = sqliteTable(
  "member_list_entry",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    batch: text("batch").notNull(), // names one list: the day it was received, "2026-12-10"
    givenName: text("given_name").notNull(),
    familyName: text("family_name").notNull(),
    email: text("email").notNull(), // lowercased
    category: text("category"), // the list's own words for the membership: "Student", "Full Membership"
    affiliation: text("affiliation"),
    startsAt: tsMs("starts_at").notNull(),
    endsAt: tsMs("ends_at").notNull(),
    personId: text("person_id").references((): AnySQLiteColumn => person.id, {
      onDelete: "set null",
    }),
    emailAdded: integer("email_added", { mode: "boolean" }).notNull().default(false),
    personCreated: integer("person_created", { mode: "boolean" }).notNull().default(false),
    // The join on Names to Review added the line's spelling to its person (a middle initial apart): undoing the join
    // takes the spelling off again.
    spellingAdded: integer("spelling_added", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(CAST(strftime('%s','now') AS INTEGER) * 1000)`),
  },
  (t) => [
    uniqueIndex("uq_member_list_entry").on(t.batch, t.email),
    index("ix_member_list_entry_person").on(t.personId),
  ],
);

// The branch officers page, one row per person: officers, advisory board, past officers (role = office, the tabs).
// A president serves two years, July 1 to June 30, starting in an odd year, so a term spans three calendar years
// (term_start 2025, term_end 2027). The code holds a current president to that rule; past rows are only checked for
// order and range, because older offices ran other lengths.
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
    // By the printed name (not the person above): the duplicate check and the search read it.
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
