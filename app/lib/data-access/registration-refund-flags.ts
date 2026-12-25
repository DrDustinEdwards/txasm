import { and, asc, desc, eq, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { heldOfPayment, type Money, summarize } from "../registration-money";
import type { DB } from "./core";
import { stillBehind } from "./payment-flags";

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

/**
 * The payment a refund recorded by hand answers: the newest whose reported refund no registration has taken up in full;
 * else, when all the money held came from one online payment, that one, so its report arriving later is already assigned.
 */
export async function refundedPayment(db: DB, registrationId: string, ledger: Money[]) {
  const payments = await db
    .select({
      id: schema.payment.id,
      provider: schema.payment.provider,
      pretend: schema.payment.pretend,
      unassigned: sql<number>`${schema.payment.refundedCents} - (SELECT coalesce(sum(e.amount_cents), 0) FROM registration_entry e WHERE e.payment_id = ${schema.payment.id} AND e.kind = 'refund')`,
    })
    .from(schema.paymentRegistration)
    .innerJoin(schema.payment, eq(schema.payment.id, schema.paymentRegistration.paymentId))
    .where(
      and(
        eq(schema.paymentRegistration.registrationId, registrationId),
        eq(schema.payment.status, "completed"),
      ),
    )
    .orderBy(desc(schema.payment.completedAt), asc(schema.payment.id));
  const held = summarize(ledger).receivedCents;
  return (
    payments.find((payment) => payment.unassigned > 0) ??
    payments.find((payment) => heldOfPayment(ledger, payment.id) === held)
  );
}
