import { and, eq, inArray } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { DB } from "./core";

export const covered = (db: DB, paymentId: string) =>
  db
    .select({ id: schema.paymentRegistration.registrationId })
    .from(schema.paymentRegistration)
    .where(eq(schema.paymentRegistration.paymentId, paymentId));

// Closes attempts nothing was taken for yet: the payer backed out, changed what they owe, or never approved. A
// `pending` attempt may already hold the payer's money, so it is never closed here, only by the provider's own word.
export const giveUp = (db: DB, where: ReturnType<typeof and>) =>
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
