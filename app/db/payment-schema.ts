import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { createdAt, edition, pk, tsMs, updatedAt, user } from "./schema";
import { registration } from "./registration-schema";

// One row per checkout attempt: one payer paying for one or more registrations of one meeting. The amount is the sum
// of those registrations when the checkout started, worked out on the server. providerOrderId is what the provider
// calls the checkout (a PayPal order, a Stripe Checkout Session); providerCaptureId is the money movement itself and
// becomes each registration's paymentRef.
export const payment = sqliteTable(
  "payment",
  {
    id: pk(),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    payerId: text("payer_id")
      .notNull()
      .references(() => user.id),
    provider: text("provider", { enum: ["paypal", "stripe"] }).notNull(),
    // Taken in a test meeting. Whatever the provider, such a payment is in no real total.
    isTest: integer("is_test", { mode: "boolean" }).notNull().default(false),
    // Made by the Test Payment provider (no network, no money). The provider column keeps `paypal`, the word list its
    // database rule fixes, so this flag is what says the row is pretend, and every route to a provider reads it first.
    pretend: integer("pretend", { mode: "boolean" }).notNull().default(false),
    providerOrderId: text("provider_order_id").notNull().unique("uq_payment_order"),
    providerCaptureId: text("provider_capture_id"),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("usd"),
    // What the provider actually took, set when it differs from amount_cents (status "mismatch").
    capturedCents: integer("captured_cents"),
    // How much of the capture the provider reports refunded so far (the larger of the amounts its refund events carried).
    // The part of it no registration's ledger holds yet is a refund received that an organizer has not assigned.
    refundedCents: integer("refunded_cents").notNull().default(0),
    // What the provider kept of the capture and what the society received, from the capture's
    // seller_receivable_breakdown (paypal_fee, net_amount). Null until a capture or a check with the provider reports
    // them: a payment from before they were stored shows a dash.
    feeCents: integer("fee_cents"),
    netCents: integer("net_cents"),
    // "pending": a capture was tried and its answer is not known, so the money may have moved. "duplicate": captured
    // after the registrations it covered were already paid, so the payer was charged twice and a refund is due.
    // "mismatch": captured for an amount (captured_cents) other than the one owed; an organizer settles it in the
    // provider's own screens.
    status: text("status", {
      enum: ["created", "pending", "completed", "failed", "refunded", "duplicate", "mismatch"],
    })
      .notNull()
      .default("created"),
    completedAt: tsMs("completed_at"),
    refundedAt: tsMs("refunded_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ix_payment_payer").on(t.payerId, t.editionId),
    index("ix_payment_capture").on(t.providerCaptureId),
    // One payment per capture: refunds and disputes find the payment by it.
    uniqueIndex("uq_payment_capture")
      .on(t.providerCaptureId)
      .where(sql`provider_capture_id is not null`),
  ],
);

export const paymentRegistration = sqliteTable(
  "payment_registration",
  {
    paymentId: text("payment_id")
      .notNull()
      .references(() => payment.id, { onDelete: "cascade" }),
    registrationId: text("registration_id")
      .notNull()
      .references(() => registration.id, { onDelete: "cascade" }),
    amountCents: integer("amount_cents").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.paymentId, t.registrationId] }),
    index("ix_payment_registration").on(t.registrationId),
  ],
);

// What the provider reported refunded on a payment, one row per refund it issued (its own id for it), so a repeated
// delivery counts once and part refunds can be summed. The payment's refunded_cents is the total they come to.
export const paymentRefund = sqliteTable(
  "payment_refund",
  {
    paymentId: text("payment_id")
      .notNull()
      .references(() => payment.id, { onDelete: "cascade" }),
    providerRefundId: text("provider_refund_id").notNull(),
    amountCents: integer("amount_cents").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.paymentId, t.providerRefundId] })],
);

// A dispute the provider opened on a captured payment (PayPal CUSTOMER.DISPUTE.*), or a capture it reversed
// (PAYMENT.CAPTURE.REVERSED, kind "reversal"). One row per dispute id, kept up to date by each event. returned_cents is
// the money the provider gave back to the payer under it; the same amount is written to the payment's refunds
// (payment_refund, key "dispute:<dispute id>" or "reversal:<reversal id>") so balances come out the same as for any refund.
export const paymentDispute = sqliteTable(
  "payment_dispute",
  {
    id: pk(),
    paymentId: text("payment_id")
      .notNull()
      .references(() => payment.id, { onDelete: "cascade" }),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["dispute", "reversal"] }).notNull(),
    providerDisputeId: text("provider_dispute_id").notNull().unique("uq_payment_dispute_ref"),
    // The provider's own words: PayPal's status (OPEN, WAITING_FOR_SELLER_RESPONSE, UNDER_REVIEW, RESOLVED), lifecycle
    // stage (INQUIRY, CHARGEBACK...), reason and outcome code. "REVERSED" for a reversal.
    status: text("status").notNull(),
    stage: text("stage"),
    reason: text("reason"),
    outcome: text("outcome"),
    amountCents: integer("amount_cents"),
    currency: text("currency").notNull().default("usd"),
    returnedCents: integer("returned_cents").notNull().default(0),
    // When the merchant must answer by, as the provider says.
    respondBy: tsMs("respond_by"),
    resolvedAt: tsMs("resolved_at"),
    // An organizer's mark that a resolved case was dealt with, so it stops needing attention on the payments list.
    handledAt: tsMs("handled_at"),
    handledById: text("handled_by_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ix_payment_dispute_payment").on(t.paymentId),
    index("ix_payment_dispute_edition").on(t.editionId),
  ],
);

// A verified provider event that matched no payment here: money the site cannot place. Stored by the provider's event id
// (a redelivery is one row), with a summary the site wrote from the event's type, ids and amount, never the payload, so
// no payer name or email is kept. An admin marks it handled once it is looked into.
export const unmatchedPaymentEvent = sqliteTable("unmatched_payment_event", {
  id: pk(),
  provider: text("provider", { enum: ["paypal", "stripe"] }).notNull(),
  providerEventId: text("provider_event_id").notNull().unique("uq_unmatched_event"),
  eventType: text("event_type").notNull(),
  resourceId: text("resource_id").notNull(),
  amountCents: integer("amount_cents"),
  currency: text("currency"),
  summary: text("summary").notNull(),
  receivedAt: tsMs("received_at").notNull(),
  handledAt: tsMs("handled_at"),
  // Plain text, not a foreign key: the record outlives the account.
  handledById: text("handled_by_id"),
});
