import { and, eq, gt, inArray } from "drizzle-orm";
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

// A capture whose answer was lost blocks a second checkout for this long; after that the payer may try again, and a
// capture that then lands on registrations already paid is caught as a duplicate.
const PENDING_BLOCKS_MS = 60 * 60 * 1000;

/**
 * Whether a payment for any of these registrations was tried and its answer is not known (status "pending", within the
 * last hour), so the money may have moved. With a payer, only that account's. A new checkout and a change of the
 * registration both wait for it.
 */
export async function pendingPayment(
  db: DB,
  registrationIds: string[],
  payerId?: string,
  now = Date.now(),
): Promise<boolean> {
  if (registrationIds.length === 0) return false;
  const [waiting] = await db
    .select({ id: schema.payment.id })
    .from(schema.payment)
    .where(
      and(
        payerId ? eq(schema.payment.payerId, payerId) : undefined,
        eq(schema.payment.status, "pending"),
        gt(schema.payment.updatedAt, new Date(now - PENDING_BLOCKS_MS)),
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
