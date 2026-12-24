import { index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { createdAt, edition, pk, tsMs, updatedAt, user } from "./schema";
import { person } from "./people-schema";
import { payment } from "./payment-schema";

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
    // Only in a test meeting: this fee is paid through the live provider, so real money moves. Every other fee of a test
    // meeting is paid with the Test Payment. Never set on a real meeting's fee (data-access/registration-fees.ts).
    realPayment: integer("real_payment", { mode: "boolean" }).notNull().default(false),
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
    // What the registration is owed or owes, in cents, from its ledger (registration_entry): the sum of its entries,
    // written in the same batch as each entry. Above zero the registrant owes it; below zero it is owed back. Null on a
    // registration from before the ledger, which has no entries yet: its payment status says what is owed (balanceOf in
    // registration-money.ts), and its first change writes the entries it implies.
    balanceCents: integer("balance_cents"),
    // The person it is for holds it: they registered themself and handed it to someone else, so that person changes,
    // cancels and pays it once signed in with its address, and the one who registered it no longer sees it (a receipt apart).
    heldByAttendee: integer("held_by_attendee", { mode: "boolean" }).notNull().default(false),
    // Changed to a new random value by every guarded write (guardedUpdate), so a writer that read the row before another
    // wrote it is refused even if both wrote in the same millisecond, which updated_at alone cannot tell apart.
    revision: text("revision").notNull().default(""),
    checkedInAt: tsMs("checked_in_at"),
    // When this registration's name badge was last put in a downloaded print (data-access/badges.ts); null until then.
    // It only drives the badge tool's "not yet printed" choice and changes no other rule.
    badgePrintedAt: tsMs("badge_printed_at"),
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
export * from "./planning-schema";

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

// A registration's ledger: one signed row for each thing that moved its money or changed what it is. The registrant's
// balance is the sum: a charge is positive, a payment negative, a refund positive (money returned), a waiver negative.
// An adjustment is the difference when a change of type or add-ons moves the total (positive up, negative down); "kept"
// is paid money the branch keeps after the refund date, positive, so it does not read as owed back. A transfer is zero:
// the registration was handed to another person. Each row says who made it and when, and a change says from what to
// what, so it is also the record a dispute has. The unique reference makes a capture or refund the provider reports
// twice one entry. actor_id is plain text, not a foreign key: the record outlives the account (as sent_email.sent_by_id);
// null is the provider's webhook.
export const registrationEntry = sqliteTable(
  "registration_entry",
  {
    id: pk(),
    registrationId: text("registration_id")
      .notNull()
      .references(() => registration.id, { onDelete: "cascade" }),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    kind: text("kind", {
      enum: ["charge", "adjustment", "payment", "refund", "waiver", "kept", "transfer"],
    }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("usd"),
    method: text("method", { enum: ["card", "paypal", "check", "invoice", "other"] }),
    // The checkout that took it, or that a refund was made against.
    paymentId: text("payment_id").references(() => payment.id, { onDelete: "set null" }),
    // The provider's capture or refund id, or a check number.
    providerRef: text("provider_ref"),
    note: text("note"),
    // A change: what it was and what it became, as the registration reads them (type and add-ons, or name and email),
    // and the totals before and after.
    fromText: text("from_text"),
    toText: text("to_text"),
    fromTotalCents: integer("from_total_cents"),
    toTotalCents: integer("to_total_cents"),
    actorId: text("actor_id"),
    // Whether the registrant or an organizer of the meeting made it; null for the provider's webhook and the system.
    actorRole: text("actor_role", { enum: ["registrant", "organizer"] }),
    createdAt: createdAt(),
  },
  (t) => [
    index("ix_registration_entry").on(t.registrationId, t.createdAt),
    index("ix_registration_entry_edition").on(t.editionId),
    unique("uq_registration_entry_ref").on(t.registrationId, t.kind, t.providerRef),
  ],
);
