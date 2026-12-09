import { sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { DEFAULT_COUNTRY } from "../lib/vocab";
import { pk, createdAt, updatedAt } from "./schema";

// Institutions: the affiliation autocomplete's list, grown by each new one an author types (deduped by
// normalized_name). Affiliation rows keep their own text.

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

// Other ways an institution is printed: an abbreviation ("UTSA"), an older name or another spelling, each beside the
// name it stands for. Matching printed names to people reads both as the same place (data-access/people-institutions.ts).
// The admin keeps the list at /admin/people/schools.
export const institutionAlias = sqliteTable("institution_alias", {
  id: pk(),
  alias: text("alias").notNull().unique(),
  name: text("name").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
