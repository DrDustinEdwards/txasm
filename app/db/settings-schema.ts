import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { createdAt, updatedAt } from "./schema";
import { DEFAULT_DELETED_RECORD_YEARS } from "../lib/retention-periods";
import {
  DEFAULT_PARENT_ORG_NAME,
  DEFAULT_PARENT_ORG_URL,
  DEFAULT_STATE_CODE,
  DEFAULT_STATE_NAME,
  DEFAULT_TIME_ZONE,
} from "../lib/vocab";

// Platform settings: one row, id 'default', with the org identity and defaults the shell reads. footerLinks is
// a JSON array of {label,url}; the currency and word-limit defaults mirror app/lib/vocab.ts.

// The default of conduct_text, a column nothing reads now; kept so the schema still matches the migrations.
const FIRST_CONDUCT_TEXT =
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
  // Registration once asked for a ticked code of conduct agreement, worded here. It asks for none now (Dustin, 2026-12-10),
  // so nothing reads these two; they go at the next rebuild of this table.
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
  // Whether the public Meetings page draws its chart of accepted abstracts per meeting. The chart counts only what is
  // already public, so switching it off hides a picture, never a record.
  showArchiveCharts: integer("show_archive_charts", { mode: "boolean" }).notNull().default(true),
  // The branch's own facts: the one time zone of every meeting, the society it belongs to, and its state.
  timeZone: text("time_zone").notNull().default(DEFAULT_TIME_ZONE),
  parentOrgName: text("parent_org_name").notNull().default(DEFAULT_PARENT_ORG_NAME),
  parentOrgUrl: text("parent_org_url").notNull().default(DEFAULT_PARENT_ORG_URL),
  stateName: text("state_name").notNull().default(DEFAULT_STATE_NAME),
  stateCode: text("state_code").notNull().default(DEFAULT_STATE_CODE),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// The last failure of each AI feature's model call and of the stored pages' purge, kept through app/lib/outcome-store.ts
// and read by /health. The table's name is from when it held only the first.
export const aiOutcomes = sqliteTable("ai_outcomes", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

// The day each code-written page last changed, for /sitemap.xml's lastmod: one row, Prelum's trackPageDates record, kept by
// the daily page-dates job (app/lib/page-dates.server.ts) through d1FireStore's get and put.
export const pageRecords = sqliteTable("page_dates", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
