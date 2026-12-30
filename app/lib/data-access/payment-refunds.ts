import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import type { PaymentProviderId } from "../payments/provider";
import { heldOfPayment, statusOf, summarize } from "../registration-money";
import { type DB } from "./core";
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { covered, followMemberships } from "./payment-attempts";
import { PaymentBusyError, PROVIDER_METHOD, providerIs } from "./payment-flags";
import { createPaymentRecords, isChargebackKey } from "./payment-records";
import { entryWrites, guardedUpdate, ledgerOf } from "./registration-ledger";
import { refusedByBatch } from "./registration-pricing";

/**
 * One refund the provider reports. `chargeback` is for money a dispute or a reversal took back: its id names the case
 * (disputeMoneyKey, reversalKey), it counts beside the seller's own refunds, and it is never changed by a repeat.
 */
export interface ReportedRefund {
  id: string;
  amountCents: number;
  cumulative: boolean;
  chargeback?: boolean;
}

/**
 * The refunds read with a capture, each filed under the provider's id for it: a later refund then adds to these, and a
 * report of one of these adds nothing.
 */
export async function fileRefunds(
  db: DB,
  paymentId: string,
  refunds: Array<{ id: string; amountCents: number }> = [],
) {
  for (const { id, amountCents } of refunds) {
    if (!id || amountCents <= 0) continue;
    await db
      .insert(schema.paymentRefund)
      .values({ paymentId, providerRefundId: id, amountCents })
      .onConflictDoNothing();
  }
}

async function refundedOnce(
  db: DB,
  provider: PaymentProviderId,
  captureId: string,
  refundedCents: number,
  refund?: ReportedRefund,
) {
  const row = await db.query.payment.findFirst({
    where: and(providerIs(provider), eq(schema.payment.providerCaptureId, captureId)),
  });
  if (!row) return "unknown" as const;
  const records = createPaymentRecords(db);
  // What the capture can hold: no figure of refunded money is kept above it.
  const cap = row.capturedCents ?? row.amountCents;
  let total = refundedCents;
  // A refund with no id of its own cannot be told from a repeat, but it is still money returned.
  let addsOne = false;
  if (refund && !refund.cumulative && !refund.id) {
    addsOne = true;
    // It adds to what is held, never replaces it.
    total = row.refundedCents + refund.amountCents;
  }
  if (refund?.id) {
    await db
      .insert(schema.paymentRefund)
      .values({
        paymentId: row.id,
        providerRefundId: refund.id,
        amountCents: refund.amountCents,
      })
      // A repeated delivery changes nothing.
      .onConflictDoNothing();
    const held = await db
      .select({
        id: schema.paymentRefund.providerRefundId,
        cents: schema.paymentRefund.amountCents,
      })
      .from(schema.paymentRefund)
      .where(eq(schema.paymentRefund.paymentId, row.id));
    const sum = (chargebacks: boolean) =>
      held
        .filter((entry) => isChargebackKey(entry.id) === chargebacks)
        .reduce((all, entry) => all + entry.cents, 0);
    // The seller's refunds, by the provider's running total when it gives one and by the sum of the refunds otherwise,
    // and the money taken back by disputes and reversals, one amount for each case.
    total = (refund.cumulative ? refundedCents : sum(false)) + sum(true);
  }
  if (total > cap) {
    await records.figuresDisagree(row, total, cap);
    total = cap;
  }
  // What the payment holds as refunded afterwards, worked out by the database in the same statement that writes it, so
  // two deliveries at once never lower it, and never above what was captured.
  const refundedNow = addsOne
    ? sql`min(${cap}, ${schema.payment.refundedCents} + ${refund?.amountCents ?? 0})`
    : sql`min(${cap}, max(${schema.payment.refundedCents}, ${total}))`;
  if (!["completed", "duplicate", "mismatch"].includes(row.status)) {
    // A delivery cut off after the money was written and before the memberships followed is finished by its repeat.
    if (row.status === "refunded") await followMemberships(db, row.id);
    return "already" as const;
  }
  const whole = total >= cap;
  const write = db
    .update(schema.payment)
    .set({
      refundedCents: refundedNow,
      ...(whole ? { status: "refunded" as const, refundedAt: new Date() } : {}),
    })
    .where(and(eq(schema.payment.id, row.id), eq(schema.payment.status, row.status)));
  // A part refund moves no registration's money; nor does the refund of a duplicate or of an amount that differed,
  // which paid none.
  if (!whole || row.status !== "completed") {
    await write;
    return whole ? ("refunded" as const) : ("partial" as const);
  }
  // The whole capture is refunded: each registration it paid for gets its share back as a refund entry, and is marked
  // refunded once nothing is held for it. A share an organizer already recorded as returned is not returned twice.
  // Only a registration this capture paid: one with a ledger has a payment entry carrying this capture's id; one from
  // before the ledger has the capture as its payment reference. A check-paid registration the payment also covers
  // (paid by hand while this checkout was open) is not refunded by it.
  const paidByThis = new Set(
    (
      await db
        .select({ id: schema.registrationEntry.registrationId })
        .from(schema.registrationEntry)
        .where(
          and(
            eq(schema.registrationEntry.kind, "payment"),
            eq(schema.registrationEntry.providerRef, captureId),
            inArray(schema.registrationEntry.registrationId, covered(db, row.id)),
          ),
        )
    ).map((entry) => entry.id),
  );
  const covering = (
    await db
      .select()
      .from(schema.registration)
      .where(
        and(
          inArray(schema.registration.id, covered(db, row.id)),
          or(
            eq(schema.registration.paymentStatus, "paid"),
            // A registration canceled before this capture landed is not marked paid, but its ledger holds the payment.
            eq(schema.registration.status, "canceled"),
          ),
        ),
      )
  ).filter((reg) =>
    reg.balanceCents === null
      ? reg.paymentStatus === "paid" && reg.paymentRef === captureId
      : paidByThis.has(reg.id),
  );
  const lines = await db
    .select({
      id: schema.paymentRegistration.registrationId,
      cents: schema.paymentRegistration.amountCents,
    })
    .from(schema.paymentRegistration)
    .where(eq(schema.paymentRegistration.paymentId, row.id));
  const shares = new Map(lines.map((line) => [line.id, line.cents]));
  const statements: BatchItem<"sqlite">[] = [];
  for (const reg of covering) {
    const ledger = await ledgerOf(db, reg);
    const back = Math.min(
      heldOfPayment(ledger, row.id) ?? shares.get(reg.id) ?? 0,
      summarize(ledger).receivedCents,
    );
    if (back <= 0) continue;
    const entry = {
      kind: "refund" as const,
      amountCents: back,
      method: PROVIDER_METHOD[provider],
      paymentId: row.id,
      providerRef: captureId,
    };
    statements.push(
      ...guardedUpdate(db, reg, {
        paymentStatus: statusOf(summarize([...ledger, entry]), reg.totalCents),
      }),
      ...entryWrites(db, reg, [entry]),
    );
  }
  await runBatch(db, [...statements, write]);
  await followMemberships(db, row.id);
  return "refunded" as const;
}

/**
 * A refund the provider reports. One of the whole capture marks the payment refunded and gives every covered
 * registration its share back as a refund entry, once. A part refund is kept on the payment and each registration's
 * list shows "refund received, not assigned" until an organizer records whose it was (registration-admin.ts).
 *
 * `refundedCents` is what the provider says is refunded in all, when it says. When it does not, `refund` is the one
 * refund this delivery reports (its own id and amount) and the total is the sum of the refunds recorded under their
 * ids: a repeated delivery adds nothing, and two part refunds add up.
 */
export async function refundCapture(
  db: DB,
  provider: PaymentProviderId,
  captureId: string,
  refundedCents: number,
  refund?: ReportedRefund,
) {
  // A registration written to meanwhile refuses the batch (guardedUpdate); the next pass reads it again.
  for (let pass = 0; ; pass += 1) {
    try {
      return await refundedOnce(db, provider, captureId, refundedCents, refund);
    } catch (error) {
      if (!refusedByBatch(error)) throw error;
      if (pass >= 2) {
        const known = await db.query.payment.findFirst({
          columns: { id: true },
          where: and(providerIs(provider), eq(schema.payment.providerCaptureId, captureId)),
        });
        throw new PaymentBusyError(known?.id ?? captureId);
      }
    }
  }
}
