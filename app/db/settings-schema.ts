import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { createdAt, updatedAt } from "./schema";
import { DEFAULT_DELETED_RECORD_YEARS } from "../lib/retention-periods";

// Platform settings: one row, id 'default', with the org identity and defaults the shell reads. footerLinks is
// a JSON array of {label,url}; the currency and word-limit defaults mirror app/lib/vocab.ts.

/** The agreement registration asked before it became a setting: what the setting holds until an admin changes it. */
export const FIRST_CONDUCT_TEXT =
  "I will treat everyone at the meeting with respect, and I understand organizers may ask anyone who does not to leave.";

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
  // profile_roles chose which groups had a public page at /people/<slug>. Those pages are gone (Dustin, 2026-12-09: no
  // pages for individuals), so nothing reads it; it goes at the next rebuild of this table. active_months is how recent a last-active date counts as an active member (admin wording).
  profileRoles: text("profile_roles"),
  activeMonths: integer("active_months").notNull().default(24),
  // The agreement a registrant ticks (meetings.$slug.register.tsx) and the address of the code of conduct it names; with
  // no text, none is asked. It starts as the sentence registration asked before it was a setting.
  conductText: text("conduct_text").default(FIRST_CONDUCT_TEXT),
  conductUrl: text("conduct_url"),
  // The refund rule: no registration fee is refunded after the meeting's early registration deadline.
  refundsEndAtEarlyDeadline: integer("refunds_end_at_early_deadline", { mode: "boolean" })
    .notNull()
    .default(true),
  // How many years after its meeting a registration keeps the name and email of someone who deleted their account: the
  // payment record is kept that long, then names no one (data-access/retention.ts).
  deletedRecordYears: integer("deleted_record_years")
    .notNull()
    .default(DEFAULT_DELETED_RECORD_YEARS),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
