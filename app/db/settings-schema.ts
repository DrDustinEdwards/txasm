import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { createdAt, updatedAt } from "./schema";

// Platform settings: one row, id 'default', with the org identity and defaults the shell reads. footerLinks is
// a JSON array of {label,url}; the currency and word-limit defaults mirror app/lib/vocab.ts.

export const platformSettings = sqliteTable("platform_settings", {
  id: text("id").primaryKey(), // always 'default'; one row enforced in the data layer
  orgName: text("org_name"), // display name, e.g. "Texas Branch ASM"
  shortName: text("short_name"), // wordmark, e.g. "TXASM"
  orgFullName: text("org_full_name"),
  tagline: text("tagline"),
  foundingYear: integer("founding_year"),
  contactEmail: text("contact_email"),
  facebookUrl: text("facebook_url"),
  footerLinks: text("footer_links"), // JSON array of { label, url }
  defaultAbstractWordLimit: integer("default_abstract_word_limit").notNull().default(250),
  // Which groups get a public page at /people/<slug>: a JSON list of profile-role keys (app/lib/vocab.ts PROFILE_ROLES); null
  // is the default list. active_months is how recent a last-active date counts as an active member (admin wording).
  profileRoles: text("profile_roles"),
  activeMonths: integer("active_months").notNull().default(24),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
