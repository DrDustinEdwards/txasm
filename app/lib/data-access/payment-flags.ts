import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Capture, PaymentProviderId } from "../payments/provider";
import type { DB } from "./core";
import { giveUp } from "./payment-attempts";

type Payment = typeof schema.payment.$inferSelect;

// A capture can still land on an attempt that was given up on: the money moved, so it counts.
export const OPEN = ["created", "pending", "failed"] as const;

/** The fee and net a capture reported, for the payment's own row; nothing when it reported none (kept as it was). */
export const feeOf = (capture: { feeCents?: number | null; netCents?: number | null }) =>
  capture.feeCents == null
    ? {}
    : { feeCents: capture.feeCents, netCents: capture.netCents ?? null };

// How a registration records a payment each provider took.
// A Test Payment is no money, so no method of payment names it: its registrations read "other", and the entry's note says Test Payment.
export const PROVIDER_METHOD = { paypal: "paypal", stripe: "card", test: "other" } as const;

type StoredProvider = typeof schema.payment.$inferSelect.provider;

/**
 * Which provider a payment row is for. The provider column's word list is fixed by its database rule (a rule cannot be
 * widened without a contract migration), so a Test Payment keeps `paypal` there and says it is pretend in `pretend`;
 * every comparison with a provider reads the pair through here, never the column alone.
 */
export const providerOf = (row: {
  provider: StoredProvider;
  pretend: boolean;
}): PaymentProviderId => (row.pretend ? "test" : row.provider);

/** The value the provider column holds for a provider. */
export const storedProvider = (id: PaymentProviderId): StoredProvider =>
  id === "test" ? "paypal" : id;

/** The rows of one provider: the column and the pretend flag together. */
export const providerIs = (id: PaymentProviderId) =>
  and(eq(schema.payment.provider, storedProvider(id)), eq(schema.payment.pretend, id === "test"));

/** Money a payment took for a registration that does not show it as paid. */
export interface MoneyBehind {
  paymentId: string;
  /** "completed": captured and recorded. "mismatch": captured for an amount other than the one owed. */
  status: "completed" | "mismatch";
  provider: PaymentProviderId;
  captureId: string | null;
  completedAt: Date | null;
  /** What the payment was for, in whole; and what it set against this registration. */
  paymentCents: number;
  lineCents: number;
  /** What the provider took, when it was not the amount owed (status "mismatch"). */
  capturedCents: number | null;
}

/**
 * True (in a query that joins payment_registration) while a payment's money is still behind the registration it covers:
 * its share is not on the ledger, or is there and was neither reversed nor refunded.
 */
export const stillBehind = sql<boolean>`(NOT EXISTS (SELECT 1 FROM registration_entry e WHERE e.registration_id = ${schema.paymentRegistration.registrationId} AND e.payment_id = ${schema.paymentRegistration.paymentId} AND e.kind = 'payment')
  OR ((SELECT sum(e.amount_cents) FROM registration_entry e WHERE e.registration_id = ${schema.paymentRegistration.registrationId} AND e.payment_id = ${schema.paymentRegistration.paymentId} AND e.kind = 'payment') < 0
    AND (SELECT sum(e.amount_cents) FROM registration_entry e WHERE e.registration_id = ${schema.paymentRegistration.registrationId} AND e.kind IN ('payment', 'refund')) < 0))`;

/**
 * The completed (or amount-mismatched) payments that cover each of these registrations, for the one place that must
 * never lose sight of money: a registration that is unpaid, canceled or being re-activated with a payment behind it.
 * A completed payment wins over a mismatch for the same registration. A registration that shows as paid is already
 * accounted for by its completed payments, so for it ask only for the mismatches (`kinds`).
 */
export async function moneyBehind(
  db: DB,
  registrationIds: string[],
  kinds: ReadonlyArray<"completed" | "mismatch"> = ["completed", "mismatch"],
): Promise<Map<string, MoneyBehind>> {
  const found = new Map<string, MoneyBehind>();
  if (registrationIds.length === 0) return found;
  const rows = await db
    .select({
      registrationId: schema.paymentRegistration.registrationId,
      lineCents: schema.paymentRegistration.amountCents,
      paymentId: schema.payment.id,
      status: schema.payment.status,
      provider: schema.payment.provider,
      pretend: schema.payment.pretend,
      captureId: schema.payment.providerCaptureId,
      completedAt: schema.payment.completedAt,
      paymentCents: schema.payment.amountCents,
      capturedCents: schema.payment.capturedCents,
    })
    .from(schema.paymentRegistration)
    .innerJoin(schema.payment, eq(schema.payment.id, schema.paymentRegistration.paymentId))
    .where(
      and(
        inList(schema.paymentRegistration.registrationId, registrationIds),
        inArray(schema.payment.status, [...kinds]),
        stillBehind,
      ),
    );
  for (const row of rows) {
    const status = row.status === "mismatch" ? "mismatch" : "completed";
    const before = found.get(row.registrationId);
    if (before?.status === "completed" && status === "mismatch") continue;
    found.set(row.registrationId, { ...row, provider: providerOf(row), status });
  }
  return found;
}

/**
 * Whether a payment for any of these registrations was tried and its answer is not known (status "pending"), so the
 * money may have moved. With a payer, only that account's. Only the provider's own answer ends it (payments.ts), never
 * the clock. A change of the registration waits for it.
 */
export async function pendingPayment(
  db: DB,
  registrationIds: string[],
  payerId?: string,
): Promise<boolean> {
  if (registrationIds.length === 0) return false;
  const [waiting] = await db
    .select({ id: schema.payment.id })
    .from(schema.payment)
    .where(
      and(
        payerId ? eq(schema.payment.payerId, payerId) : undefined,
        eq(schema.payment.status, "pending"),
        inArray(
          schema.payment.id,
          db
            .select({ id: schema.paymentRegistration.paymentId })
            .from(schema.paymentRegistration)
            .where(inList(schema.paymentRegistration.registrationId, registrationIds)),
        ),
      ),
    )
    .limit(1);
  return Boolean(waiting);
}

// The money moved but not for the amount owed. The payment is marked so, with what was taken, and the registrations
// stay as they were: the organizer's list shows it, and no new checkout starts while it stands.
export async function markMismatch(
  db: DB,
  row: Payment,
  capture: Capture,
): Promise<"mismatch" | "already"> {
  const [marked] = await db
    .update(schema.payment)
    .set({
      status: "mismatch",
      providerCaptureId: capture.captureId,
      capturedCents: capture.amountCents,
      completedAt: new Date(),
      ...feeOf(capture),
    })
    .where(and(eq(schema.payment.id, row.id), inArray(schema.payment.status, OPEN)))
    .returning({ id: schema.payment.id });
  // Another delivery of the same capture marked it first, and told the payer.
  if (!marked) return "already";
  logEvent(
    "payment_mismatch",
    {
      payment: row.id,
      provider: row.provider,
      owedCents: row.amountCents,
      takenCents: capture.amountCents,
      currency: capture.currency,
    },
    { level: "error" },
  );
  return "mismatch";
}

// A checkout started for the old total or the old person can no longer be taken: it is closed, and a late capture is caught.
export const closeAttempts = (db: DB, registrationId: string) =>
  giveUp(
    db,
    inArray(
      schema.payment.id,
      db
        .select({ id: schema.paymentRegistration.paymentId })
        .from(schema.paymentRegistration)
        .where(eq(schema.paymentRegistration.registrationId, registrationId)),
    ),
  );

/**
 * A payment could not be recorded because the registrations it covers kept being written to by someone else, through
 * every pass allowed. Nothing was saved and the payer may have been charged, so it is logged as an error with the
 * payment's id, and the caller shows "being confirmed" (the webhook and the scheduled check record it on their next try).
 */
export class PaymentBusyError extends Error {
  constructor(readonly paymentId: string) {
    super("The payment could not be recorded yet because its registrations were changing.");
    this.name = "PaymentBusyError";
    logEvent("payment_record_busy", { payment: paymentId }, { level: "error" });
  }
}

/** What a registration shows of a dispute or reversal on a payment that covered it. */
export interface DisputedRegistration {
  kind: "dispute" | "reversal";
  open: boolean;
  outcome: string | null;
}

/** Whether a dispute or reversal still needs an organizer: open, or resolved and not yet marked handled. */
export const needsAttention = (c: { resolvedAt: Date | null; handledAt: Date | null }) =>
  c.resolvedAt === null || c.handledAt === null;

/**
 * The case to show for a payment, from its cases oldest first: an open one, else one resolved and not handled (the
 * newest of each), else the newest. So an earlier case that needs an organizer is not hidden by a later one.
 */
export function pickCase<T extends { resolvedAt: Date | null; handledAt: Date | null }>(
  oldestFirst: T[],
): T | undefined {
  const pending = oldestFirst.filter(needsAttention);
  const pool = pending.length > 0 ? pending : oldestFirst;
  return [...pool].reverse().find((c) => c.resolvedAt === null) ?? pool.at(-1);
}

/** The dispute or reversal that needs an organizer on a payment covering each registration of a meeting, so the registrations list flags it. */
export async function disputedRegistrations(
  db: DB,
  editionId: string,
): Promise<Map<string, DisputedRegistration>> {
  const rows = await db
    .select({
      registrationId: schema.paymentRegistration.registrationId,
      kind: schema.paymentDispute.kind,
      resolvedAt: schema.paymentDispute.resolvedAt,
      handledAt: schema.paymentDispute.handledAt,
      outcome: schema.paymentDispute.outcome,
    })
    .from(schema.paymentDispute)
    .innerJoin(
      schema.paymentRegistration,
      eq(schema.paymentRegistration.paymentId, schema.paymentDispute.paymentId),
    )
    .where(eq(schema.paymentDispute.editionId, editionId))
    // Oldest first, so the newest wins.
    .orderBy(asc(schema.paymentDispute.updatedAt));
  const by = new Map<string, typeof rows>();
  for (const row of rows) by.set(row.registrationId, [...(by.get(row.registrationId) ?? []), row]);
  const shown = new Map<string, DisputedRegistration>();
  for (const [id, cases] of by) {
    const one = pickCase(cases.filter(needsAttention));
    if (one) shown.set(id, { kind: one.kind, open: one.resolvedAt === null, outcome: one.outcome });
  }
  return shown;
}
