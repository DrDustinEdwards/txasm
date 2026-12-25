import { and, eq, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { heldByPayment, type Money } from "../registration-money";
import type { DB } from "./core";
import { PROVIDER_METHOD, providerOf, stillBehind } from "./payment-flags";

/**
 * Registrations owed money back for a payment reason the row itself does not show, across the given meetings:
 * `orphaned` was canceled while a payment for it was in flight (the money was taken but the row never became paid),
 * `paidTwice` was charged twice (a second capture landed on a registration another payment had already paid).
 */
export async function refundFlags(
  db: DB,
  editionIds: string[],
): Promise<{ orphaned: Set<string>; paidTwice: Set<string> }> {
  // Both read together: one wave.
  const [orphans, twice] = await Promise.all([
    db
      .select({ id: schema.registration.id })
      .from(schema.registration)
      .innerJoin(
        schema.paymentRegistration,
        eq(schema.paymentRegistration.registrationId, schema.registration.id),
      )
      .innerJoin(schema.payment, eq(schema.payment.id, schema.paymentRegistration.paymentId))
      .where(
        and(
          inList(schema.registration.editionId, editionIds),
          eq(schema.registration.status, "canceled"),
          eq(schema.registration.paymentStatus, "unpaid"),
          eq(schema.payment.status, "completed"),
          stillBehind,
        ),
      ),
    db
      .select({ id: schema.paymentRegistration.registrationId })
      .from(schema.paymentRegistration)
      .innerJoin(schema.payment, eq(schema.payment.id, schema.paymentRegistration.paymentId))
      .where(
        and(inList(schema.payment.editionId, editionIds), eq(schema.payment.status, "duplicate")),
      ),
  ]);
  return {
    orphaned: new Set(orphans.map((o) => o.id)),
    paidTwice: new Set(twice.map((o) => o.id)),
  };
}

/** One payment a registration still holds money of, for the treasurer to say which one a refund returns. */
export interface HeldPayment {
  /** The online payment; null for what was recorded by hand. */
  paymentId: string | null;
  heldCents: number;
  /** How a refund of it is recorded; none for one recorded by hand. */
  method: (typeof PROVIDER_METHOD)[keyof typeof PROVIDER_METHOD] | null;
  paidAt: Date | null;
  /** What the provider already reports refunded of it that no registration has recorded. */
  reportedCents: number;
}

/** The payments a registration's money is held from, oldest first (heldByPayment). */
export async function heldPayments(db: DB, ledger: Money[]): Promise<HeldPayment[]> {
  const held = heldByPayment(ledger);
  const ids = [...held.keys()].filter((id) => id !== null);
  const online =
    ids.length === 0
      ? []
      : await db
          .select({
            id: schema.payment.id,
            provider: schema.payment.provider,
            pretend: schema.payment.pretend,
            paidAt: schema.payment.completedAt,
            reportedCents: sql<number>`max(0, ${schema.payment.refundedCents} - (SELECT coalesce(sum(e.amount_cents), 0) FROM registration_entry e WHERE e.payment_id = ${schema.payment.id} AND e.kind = 'refund'))`,
          })
          .from(schema.payment)
          .where(inList(schema.payment.id, ids));
  return [...held].map(([paymentId, heldCents]) => {
    const payment = online.find((one) => one.id === paymentId);
    return {
      paymentId,
      heldCents,
      method: payment ? PROVIDER_METHOD[providerOf(payment)] : null,
      paidAt: payment?.paidAt ?? null,
      reportedCents: payment?.reportedCents ?? 0,
    };
  });
}
