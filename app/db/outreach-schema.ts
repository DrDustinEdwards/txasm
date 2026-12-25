import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createdAt, edition, pk, tsMs, updatedAt } from "./schema";

import type { SentEmailKind } from "../lib/vocab";
export type SentEmailOutcome = "sending" | "sent" | "not_configured" | "failed";

// Mail the site sent on an organizer's or a system's behalf, one row per recipient, so a chair sees who was told what and
// when ("last sent") and a failure is not silent. outcome "not_configured" is a send made while email is still off.
export const sentEmail = sqliteTable(
  "sent_email",
  {
    id: pk(),
    editionId: text("edition_id").references(() => edition.id, { onDelete: "cascade" }),
    // One of SENT_EMAIL_KINDS (app/lib/vocab.ts).
    kind: text("kind").$type<SentEmailKind>().notNull(),
    toEmail: text("to_email").notNull(), // lowercased
    toName: text("to_name"),
    subject: text("subject").notNull(),
    // sending (claimed just before the send, settled after it), sent, not_configured (email is off), or failed.
    outcome: text("outcome").$type<SentEmailOutcome>().notNull(),
    detail: text("detail"), // the refusal code of a failed send
    // The account that sent it; null for a notice the site sent by itself (data-access/notices.ts). Plain text, not a foreign key: the log outlives the account (as meeting_role.granted_user_id).
    sentById: text("sent_by_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("ix_sent_email_edition").on(t.editionId, t.kind, t.createdAt),
    index("ix_sent_email_sender").on(t.sentById),
  ],
);

// What a meeting's certificates say and who signs them. Every field is optional: a certificate is not offered until its
// wording is set, and a signer left blank is left off the page. releasedAt is when presenters and winners may download
// their own; the chair can always download.
export const editionCertificate = sqliteTable("edition_certificate", {
  editionId: text("edition_id")
    .primaryKey()
    .references(() => edition.id, { onDelete: "cascade" }),
  presentationHeading: text("presentation_heading"),
  presentationText: text("presentation_text"),
  awardHeading: text("award_heading"),
  awardText: text("award_text"),
  attendanceHeading: text("attendance_heading"),
  attendanceText: text("attendance_text"),
  signer1Name: text("signer1_name"),
  signer1Title: text("signer1_title"),
  signer2Name: text("signer2_name"),
  signer2Title: text("signer2_title"),
  releasedAt: tsMs("released_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// What a meeting remembers about printing its name badges: the insert stock it prints on (badge-sheets.ts) and the fine
// adjustment its printer needs, in hundredths of an inch, so the next print starts where the last one lined up.
export const editionBadgeSetting = sqliteTable("edition_badge_setting", {
  editionId: text("edition_id")
    .primaryKey()
    .references(() => edition.id, { onDelete: "cascade" }),
  sheet: text("sheet").notNull(),
  offsetX: integer("offset_x").notNull().default(0),
  offsetY: integer("offset_y").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
