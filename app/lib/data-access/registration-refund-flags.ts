import { and, eq } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import type { DB } from "./core";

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
