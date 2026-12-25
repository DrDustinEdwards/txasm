import { and, eq, gt, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { type DB } from "./core";
import { deadlinePassed } from "../format";
import { membershipWrites } from "./membership";
import { statusOf, summarize } from "../registration-money";
import { refuseOverLimit } from "./registration-pricing";
import {
  type EntryInput,
  entryWrites,
  guardedUpdate,
  ledgerOf,
  runGuarded,
} from "./registration-ledger";

type Registration = typeof schema.registration.$inferSelect;

// A change to a registration and what it does to the person's membership, as one batch. With ledger entries, they are
// written with it, the cached balance follows, and the payment status is what the ledger then says (unless the change names
// one). A change that takes places of `limited` fees is refused when that passes a limit.
export async function saveRegistration(
  db: DB,
  row: Registration,
  changes: Partial<typeof schema.registration.$inferInsert>,
  entries: EntryInput[] = [],
  limited: Parameters<typeof refuseOverLimit>[2] = [],
) {
  // A cancellation keeps its time, which decides whether the fee is refunded; bringing it back clears it, and any
  // check-in from before: the person has to arrive again.
  let patch = changes;
  if (changes.status && changes.status !== row.status) {
    const restored = changes.status === "active";
    patch = {
      ...(!("canceledAt" in changes) && { canceledAt: restored ? null : new Date() }),
      ...(restored && { checkedInAt: null }),
      ...changes,
    };
  }
  // Only a move of money can change the payment status; a history line (statusEntry) moves none.
  if (entries.some((entry) => entry.amountCents !== 0) && !patch.paymentStatus) {
    const ledger = summarize([...(await ledgerOf(db, row)), ...entries]);
    patch = { ...patch, paymentStatus: statusOf(ledger, patch.totalCents ?? row.totalCents) };
  }
  const next = { ...row, ...patch } as Registration;
  // Written only if no one else wrote to the registration since it was read (a refusal says so and saves nothing).
  await runGuarded(db, [
    ...guardedUpdate(db, row, patch),
    ...(entries.length > 0 ? entryWrites(db, row, entries) : []),
    ...(await membershipWrites(db, next)),
    ...(limited.length > 0 ? [refuseOverLimit(db, row.id, limited)] : []),
  ]);
}

/** The history line for a cancellation or a restore: a change that moves no money. */
export const statusEntry = (
  to: "active" | "canceled",
  by: Pick<EntryInput, "actorId" | "actorRole">,
): EntryInput => ({
  kind: "adjustment",
  amountCents: 0,
  fromText: to === "canceled" ? "Active" : "Canceled",
  toText: to === "canceled" ? "Canceled" : "Active",
  ...by,
});

/** Whether a registration was canceled after the no-refund date it carries. */
export function pastRefundDeadline(
  row: Pick<Registration, "noRefundAfter" | "canceledAt" | "status">,
): boolean {
  return (
    row.status === "canceled" &&
    row.noRefundAfter !== null &&
    row.canceledAt !== null &&
    deadlinePassed(row.noRefundAfter, row.canceledAt)
  );
}

// Why a hand edit cannot undo a payment taken online: the registration and the payment record would disagree, and the
// payer would be asked to pay again for what they already paid.
export const PAID_ONLINE =
  "This registration was paid online. Refund it in PayPal first; it is marked refunded here when PayPal reports the refund.";

/** The refund entries written to a meeting's ledgers, summed by the payment each one answers (null: none named). */
export const refundEntriesByPayment = (db: DB, editionId: string) =>
  db
    .select({
      paymentId: schema.registrationEntry.paymentId,
      cents: sql<number>`coalesce(sum(${schema.registrationEntry.amountCents}), 0)`,
    })
    .from(schema.registrationEntry)
    .where(
      and(
        eq(schema.registrationEntry.editionId, editionId),
        eq(schema.registrationEntry.kind, "refund"),
      ),
    )
    .groupBy(schema.registrationEntry.paymentId);

// For each registration, the part of its payments' refunds that no ledger holds: what the provider reports refunded on a
// payment (refunded_cents) less the refund entries written against it. It shows in full on every registration the payment
// took, since any of them may be whose it was; recording it on one clears it from all.
export async function unassignedRefunds(db: DB, editionId: string): Promise<Map<string, number>> {
  const refunded = await db
    .select({ id: schema.payment.id, cents: schema.payment.refundedCents })
    .from(schema.payment)
    .where(
      and(
        eq(schema.payment.editionId, editionId),
        eq(schema.payment.status, "completed"),
        gt(schema.payment.refundedCents, 0),
      ),
    );
  const found = new Map<string, number>();
  if (refunded.length === 0) return found;
  const assigned = await refundEntriesByPayment(db, editionId);
  const lines = await db
    .select({
      paymentId: schema.paymentRegistration.paymentId,
      registrationId: schema.paymentRegistration.registrationId,
    })
    .from(schema.paymentRegistration)
    .innerJoin(schema.payment, eq(schema.payment.id, schema.paymentRegistration.paymentId))
    .where(and(eq(schema.payment.editionId, editionId), gt(schema.payment.refundedCents, 0)));
  for (const payment of refunded) {
    const left =
      payment.cents - Number(assigned.find((a) => a.paymentId === payment.id)?.cents ?? 0);
    if (left <= 0) continue;
    for (const line of lines.filter((l) => l.paymentId === payment.id)) {
      found.set(line.registrationId, (found.get(line.registrationId) ?? 0) + left);
    }
  }
  return found;
}
