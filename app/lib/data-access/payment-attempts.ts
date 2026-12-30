import { and, eq, inArray, type SQL } from "drizzle-orm";
import * as schema from "../../db/schema";
import { type DB } from "./core";
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { membershipWrites } from "./membership";
import { dueCentsOf } from "../registration-money";

export const covered = (db: DB, paymentId: string) =>
  db
    .select({ id: schema.paymentRegistration.registrationId })
    .from(schema.paymentRegistration)
    .where(eq(schema.paymentRegistration.paymentId, paymentId));

// What a payment took for each registration it covers, by registration.
export async function linesOf(db: DB, paymentId: string) {
  const rows = await db
    .select({
      id: schema.paymentRegistration.registrationId,
      cents: schema.paymentRegistration.amountCents,
    })
    .from(schema.paymentRegistration)
    .where(eq(schema.paymentRegistration.paymentId, paymentId));
  return new Map(rows.map((line) => [line.id, line.cents]));
}

// True while every registration the attempt covers is still active and owes exactly what the attempt asked of it: all of
// it for an unpaid registration, the difference for a paid one a change made dearer. The attempt may not be captured,
// reused or kept once any line differs (a registration canceled, paid, or changed since).
export async function stillOwed(db: DB, row: { id: string }) {
  const regs = await db
    .select()
    .from(schema.registration)
    .where(
      and(
        inArray(schema.registration.id, covered(db, row.id)),
        eq(schema.registration.status, "active"),
        inArray(schema.registration.paymentStatus, ["unpaid", "paid"]),
      ),
    );
  const asked = await linesOf(db, row.id);
  const owing = regs.filter((reg) => dueCentsOf(reg) > 0);
  return owing.length === asked.size && owing.every((reg) => dueCentsOf(reg) === asked.get(reg.id));
}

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

// Marks an attempt that has not ended pending, before its capture is asked for: a stop in between leaves it as money that
// may have moved, which nothing but the provider's own word closes. No row when it was closed or settled already.
export const claimAttempt = (db: DB, where: SQL | undefined) =>
  db
    .update(schema.payment)
    .set({ status: "pending", updatedAt: new Date() })
    .where(and(where, inArray(schema.payment.status, ["created", "pending"])))
    .returning({ id: schema.payment.id });

// Brings each covered registration's membership in line with what the payment just did to it. Safe to repeat.
export async function followMemberships(db: DB, paymentId: string) {
  const rows = await db
    .select()
    .from(schema.registration)
    .where(inArray(schema.registration.id, covered(db, paymentId)));
  for (const row of rows) await runBatch(db, await membershipWrites(db, row));
}
