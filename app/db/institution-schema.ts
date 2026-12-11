import { integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { DEFAULT_COUNTRY } from "../lib/vocab";
import { pk, createdAt, updatedAt } from "./schema";

// Institutions: the school list. The affiliation autocomplete offers it, an author's new school grows it (deduped by
// normalized_name), and matching printed names to people reads a printed line against it. Each school is listed by its
// current name; an old name or another spelling is an institution_alias. Affiliation rows keep their own text.

export const institution = sqliteTable(
  "institution",
  {
    id: pk(),
    name: text("name").notNull(),
    city: text("city"),
    region: text("region"), // state or province
    country: text("country").default(DEFAULT_COUNTRY),
    normalizedName: text("normalized_name").notNull(), // lowercased, trimmed
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("uq_institution_normalized").on(t.normalizedName)],
);

// The email domains of the schools on the list ("tamu.edu"): an address there says where its owner works or studies. A
// school's subdomain ("jaguar.tamu.edu") can name another school. `name` is the school's current name.
export const institutionDomain = sqliteTable("institution_domain", {
  domain: text("domain").primaryKey(),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

// Other ways an institution is printed: an abbreviation ("UTSA"), a former name or another spelling, each beside the
// school's current name. Matching printed names to people reads both as the same place (data-access/people-institutions.ts),
// and the autocomplete offers only the current name. A former name keeps the last year it was used: records from before
// then still print it, as the school was called at the time. The admin keeps the list at /admin/people/schools.
export const institutionAlias = sqliteTable("institution_alias", {
  id: pk(),
  alias: text("alias").notNull().unique(),
  name: text("name").notNull(),
  formerUntil: integer("former_until"), // the last year a former name was the school's name; null for another spelling
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
