import { and, eq, inArray } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import type { DB } from "./core";

// How a registration records a payment each provider took.
export const PROVIDER_METHOD = { paypal: "paypal", stripe: "card" } as const;

/** Money a payment took for a registration that does not show it as paid. */
export interface MoneyBehind {
  paymentId: string;
  /** "completed": captured and recorded. "mismatch": captured for an amount other than the one owed. */
  status: "completed" | "mismatch";
  provider: "paypal" | "stripe";
  captureId: string | null;
  completedAt: Date | null;
  /** What the payment was for, in whole; and what it set against this registration. */
  paymentCents: number;
  lineCents: number;
  /** What the provider took, when it was not the amount owed (status "mismatch"). */
  capturedCents: number | null;
}

/**
 * The completed (or amount-mismatched) payments that cover each of these registrations, for the one place that must
 * never lose sight of money: a registration that is unpaid, canceled or being re-activated with a payment behind it.
 * A completed payment wins over a mismatch for the same registration.
 */
export async function moneyBehind(
  db: DB,
  registrationIds: string[],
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
        inArray(schema.payment.status, ["completed", "mismatch"]),
      ),
    );
  for (const row of rows) {
    const status = row.status === "mismatch" ? "mismatch" : "completed";
    const before = found.get(row.registrationId);
    if (before?.status === "completed" && status === "mismatch") continue;
    found.set(row.registrationId, { ...row, status });
  }
  return found;
}
