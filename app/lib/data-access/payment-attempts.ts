import { and, eq, inArray, type SQL } from "drizzle-orm";
import * as schema from "../../db/schema";
import { type DB } from "./core";
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { membershipWrites } from "./membership";

export const covered = (db: DB, paymentId: string) =>
  db
    .select({ id: schema.paymentRegistration.registrationId })
    .from(schema.paymentRegistration)
    .where(eq(schema.paymentRegistration.paymentId, paymentId));

// Closes attempts nothing was taken for yet: the payer backed out, changed what they owe, or never approved. A
// `pending` attempt may already hold the payer's money, so it is never closed here, only by the provider's own word.
export const giveUp = (db: DB, where: SQL | undefined) =>
  db
    .update(schema.payment)
    .set({ status: "failed" })
    .where(and(where, eq(schema.payment.status, "created")));

// The provider says the attempt took nothing and never will (refused, denied, voided, expired).
export const endAttempt = (db: DB, where: ReturnType<typeof and>) =>
  db
    .update(schema.payment)
    .set({ status: "failed" })
    .where(and(where, inArray(schema.payment.status, ["created", "pending"])));

// Brings each covered registration's membership in line with what the payment just did to it. Safe to repeat.
export async function followMemberships(db: DB, paymentId: string) {
  const rows = await db
    .select()
    .from(schema.registration)
    .where(inArray(schema.registration.id, covered(db, paymentId)));
  for (const row of rows) await runBatch(db, await membershipWrites(db, row));
}
