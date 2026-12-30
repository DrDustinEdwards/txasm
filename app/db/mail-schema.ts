import { sql } from "drizzle-orm";
import { index, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { createdAt, pk } from "./schema";

// Where mail to an address at the site's domain goes (workers/mail.ts). One row is one inbox an address forwards to, so
// an address with three rows reaches three people. A row with no destination has no inbox of its own: it stands for the
// email of every current officer on the Branch Officers page, so the list follows the officers.
export const mailForward = sqliteTable(
  "mail_forward",
  {
    id: pk(),
    // The part before the @, lower case.
    address: text("address").notNull(),
    destination: text("destination"),
    createdAt: createdAt(),
  },
  (t) => [
    index("ix_mail_forward_address").on(t.address),
    unique("uq_mail_forward").on(t.address, t.destination),
    // SQLite counts two nulls as different, so the officers' row of an address has its own rule.
    uniqueIndex("uq_mail_forward_officers")
      .on(t.address)
      .where(sql`destination is null`),
  ],
);

// Why an address is undeliverable: Cloudflare Email Service refuses it because mail to it hard-bounced ("hard_bounce")
// or was reported as spam ("complaint"), or the send was refused as suppressed with no reason given ("suppressed").
export const UNDELIVERABLE_REASONS = ["hard_bounce", "complaint", "suppressed"] as const;
export type UndeliverableReason = (typeof UNDELIVERABLE_REASONS)[number];

// An address the site stopped mailing, one row per lowercased address (app/lib/data-access/undeliverable.ts). It is keyed
// by the address, not by a person, because mail also goes to addresses that are on no person_email row (a registration's
// own address); a person's page lists the rows that match its addresses. A row goes when an admin clears it.
export const undeliverableAddress = sqliteTable("undeliverable_address", {
  id: pk(),
  email: text("email").notNull().unique(), // lowercased
  reason: text("reason").notNull(), // one of UNDELIVERABLE_REASONS; checked in the data layer, so no trigger set is needed
  createdAt: createdAt(),
});
