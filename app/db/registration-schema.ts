import { index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { createdAt, edition, pk, tsMs, updatedAt, user } from "./schema";
import { person } from "./people-schema";

// Registration. A meeting defines its own fee types: "attendance" rows are what a person registers as (one each),
// "addon" rows are extras they can add (a hotel room, a banquet guest). Money is whole cents.

export const registrationCategory = sqliteTable(
  "registration_category",
  {
    id: pk(),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["attendance", "addon"] })
      .notNull()
      .default("attendance"),
    label: text("label").notNull(),
    description: text("description"),
    amountCents: integer("amount_cents").notNull(),
    // The early price holds until earlyUntil; both set or both null.
    earlyAmountCents: integer("early_amount_cents"),
    earlyUntil: tsMs("early_until"),
    capacity: integer("capacity"), // null = no limit
    currency: text("currency").notNull().default("usd"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("ix_reg_category_edition").on(t.editionId)],
);

// One row per attendee per meeting. registeredById is the account that filled the form in, which is the attendee or
// someone registering them (a mentor registering students). Label and amounts are copied at registration, so a later
// fee change never rewrites what a person agreed to pay.
export const registration = sqliteTable(
  "registration",
  {
    id: pk(),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    registeredById: text("registered_by_id")
      .notNull()
      .references(() => user.id),
    personId: text("person_id").references(() => person.id, { onDelete: "set null" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => registrationCategory.id),
    categoryLabel: text("category_label").notNull(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    email: text("email").notNull(), // lowercased
    institution: text("institution"),
    badgeName: text("badge_name"),
    dietary: text("dietary"),
    accessNeeds: text("access_needs"),
    emergencyContact: text("emergency_contact"),
    photoOk: integer("photo_ok", { mode: "boolean" }).notNull().default(true),
    // The branch keeps no registration fee after the early deadline. The date the form, the invoice and the registration
    // mail showed is copied here, so a refund request or a payment dispute has the record. Registration no longer asks for
    // a ticked agreement (Dustin, 2026-12-10), so the two agreed-at times are written by nothing new and go at the next
    // rebuild of this table.
    conductAgreedAt: tsMs("conduct_agreed_at"),
    noRefundAfter: tsMs("no_refund_after"),
    refundPolicyAgreedAt: tsMs("refund_policy_agreed_at"),
    status: text("status", { enum: ["active", "canceled"] })
      .notNull()
      .default("active"),
    totalCents: integer("total_cents").notNull(),
    currency: text("currency").notNull().default("usd"),
    paymentStatus: text("payment_status", { enum: ["unpaid", "paid", "refunded", "waived"] })
      .notNull()
      .default("unpaid"),
    paymentMethod: text("payment_method", {
      enum: ["card", "paypal", "check", "invoice", "other"],
    }),
    paymentRef: text("payment_ref"), // the provider's id, a check number, an invoice number
    paidAt: tsMs("paid_at"),
    // What has been received for this registration, in cents, net of refunds recorded here. Null on a registration paid
    // before a registration could change: it then counts as paid in full when its payment status is "paid" (paidCentsOf in
    // registration-money.ts). The balance due is the total less this, never below zero.
    paidCents: integer("paid_cents"),
    // Paid money a change of the registration took past its new total and that is to be returned, by hand in the provider's
    // screens. Cleared when an organizer records the refund (data-access/registration-change.ts).
    refundDueCents: integer("refund_due_cents").notNull().default(0),
    checkedInAt: tsMs("checked_in_at"),
    // What the QR code on the registration holds, made the first time it is shown (data-access/check-in.ts). Unique, and
    // not guessable: the desk trusts a scanned code as the person's arrival.
    checkInCode: text("check_in_code"),
    // When it was last canceled; null while active. Decides whether a paid fee is owed back (noRefundAfter).
    canceledAt: tsMs("canceled_at"),
    adminNote: text("admin_note"),
    // When the person's account was deleted (data-access/account.ts). The daily prune blanks the name and email of a
    // registration that has it, once the meeting is the platform's deleted_record_years old.
    accountDeletedAt: tsMs("account_deleted_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("uq_registration_email").on(t.editionId, t.email),
    unique("uq_registration_check_in_code").on(t.checkInCode),
    index("ix_registration_by").on(t.registeredById),
    index("ix_registration_person").on(t.personId),
    index("ix_registration_category").on(t.categoryId),
  ],
);

export const registrationItem = sqliteTable(
  "registration_item",
  {
    id: pk(),
    registrationId: text("registration_id")
      .notNull()
      .references(() => registration.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => registrationCategory.id),
    label: text("label").notNull(),
    quantity: integer("quantity").notNull().default(1),
    amountCents: integer("amount_cents").notNull(), // each
  },
  (t) => [
    index("ix_registration_item").on(t.registrationId),
    index("ix_registration_item_category").on(t.categoryId),
  ],
);
export * from "./service-schema";
export * from "./payment-schema";
export * from "./judging-schema";
export * from "./contact-schema";
export * from "./mail-schema";
export * from "./outreach-schema";

// What a meeting lets a registrant do after registering. editsUntil is when they may still change the answers they gave
// (badge name, diet, access needs); null means until the meeting starts.
export const registrationSetting = sqliteTable("registration_setting", {
  editionId: text("edition_id")
    .primaryKey()
    .references(() => edition.id, { onDelete: "cascade" }),
  editsUntil: tsMs("edits_until"),
  updatedAt: updatedAt(),
});
export * from "./officer-access-schema";

// One row for each change made to a registration after it was made: a different type or add-ons, another person in
// its place, or a refund recorded as returned. It is the record a dispute has: who changed it and when, from what to what, the totals before and after, and
// what had been paid and what was owed back at that moment. changedById is plain text, not a foreign key: the record
// outlives the account (as sent_email.sent_by_id).
export const registrationChange = sqliteTable(
  "registration_change",
  {
    id: pk(),
    registrationId: text("registration_id")
      .notNull()
      .references(() => registration.id, { onDelete: "cascade" }),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["type", "person", "refund"] }).notNull(),
    changedById: text("changed_by_id").notNull(),
    // Whether the registrant or an organizer of the meeting made it.
    changedBy: text("changed_by", { enum: ["registrant", "organizer"] }).notNull(),
    // What it was and what it became, as the registration reads them: the type and add-ons, or the name and email.
    fromText: text("from_text").notNull(),
    toText: text("to_text").notNull(),
    fromTotalCents: integer("from_total_cents").notNull(),
    toTotalCents: integer("to_total_cents").notNull(),
    // Paid so far after the change, and the part of it owed back.
    paidCents: integer("paid_cents").notNull(),
    refundDueCents: integer("refund_due_cents").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("ix_registration_change").on(t.registrationId, t.createdAt)],
);
