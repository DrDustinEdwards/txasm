import { logEvent } from "@dustinedwards/site-runtime/log";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { chunked, inList, rowsPerInsert } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import type { Capture, Checkout, PaymentProviderId } from "../payments/provider";
import { type Actor, type DB, NotFoundError, runBatch, ValidationError } from "./core";
import { membershipWrites } from "./membership";
import {
  feeOf,
  markMismatch,
  moneyBehind,
  OPEN,
  PaymentBusyError,
  PROVIDER_METHOD,
  providerOf,
  storedProvider,
} from "./payment-flags";
import { dueCentsOf, statusOf, summarize } from "../registration-money";
import { controlsWhere } from "./registration-attendee";
import { entryWrites, guardedUpdate, ledgerOf } from "./registration-ledger";
import { refusedByBatch } from "./registration-pricing";
import { isTestMeeting } from "./real-only";
import { channelOf as channelIn, type PaymentChannel } from "./payment-channel";
import { covered, endAttempt, followMemberships, giveUp } from "./payment-attempts";
import { refundCapture } from "./payment-refunds";

export type Payment = typeof schema.payment.$inferSelect;

export const STILL_CONFIRMING =
  "Your earlier payment for this meeting is still being confirmed. This page will show it as paid once it clears. Please do not pay again, so you are not charged twice.";

/** What a checkout is for, worked out here from the payer's unpaid registrations. */
export interface CheckoutQuote {
  paymentId: string;
  /** Which provider takes it: decided here from the meeting and the fees, never from the browser (see `channelFor`). */
  channel: PaymentChannel;
  amountCents: number;
  currency: string;
  count: number;
}

export type SettleOutcome =
  | "completed"
  | "already"
  | "mismatch"
  | "orphan"
  | "duplicate"
  | "refunded";

// How many of a payer's open attempts a new checkout asks the provider about first.
const CHECKED_PER_RUN = 10;

// What a payment took for each registration it covers, by registration.
async function linesOf(db: DB, paymentId: string) {
  const rows = await db
    .select({
      id: schema.paymentRegistration.registrationId,
      cents: schema.paymentRegistration.amountCents,
    })
    .from(schema.paymentRegistration)
    .where(eq(schema.paymentRegistration.paymentId, paymentId));
  return new Map(rows.map((line) => [line.id, line.cents]));
}

// True when a registration this payment covers is active and already settled by something else: another capture, or an
// organizer's own record. Asked only when none of them still owes anything. A registration this very capture paid does
// not count (a retry after the first half ran).
async function paidByAnother(db: DB, paymentId: string, captureId: string) {
  const [other] = await db
    .select({ id: schema.registration.id })
    .from(schema.registration)
    .where(
      and(
        inArray(schema.registration.id, covered(db, paymentId)),
        eq(schema.registration.status, "active"),
        inArray(schema.registration.paymentStatus, ["paid", "refunded", "waived"]),
      ),
    );
  if (!other) return false;
  const [mine] = await db
    .select({ id: schema.registration.id })
    .from(schema.registration)
    .where(
      and(
        inArray(schema.registration.id, covered(db, paymentId)),
        or(
          eq(schema.registration.paymentRef, captureId),
          inArray(
            schema.registration.id,
            db
              .select({ id: schema.registrationEntry.registrationId })
              .from(schema.registrationEntry)
              .where(
                and(
                  eq(schema.registrationEntry.kind, "payment"),
                  eq(schema.registrationEntry.providerRef, captureId),
                ),
              ),
          ),
        ),
      ),
    )
    .limit(1);
  return !mine;
}

// Marks a payment completed and its registrations paid; the second time it changes nothing: the return from the
// provider and its webhook both end here, in either order. A capture that finds every registration it covered already
// paid by something else is a duplicate: the payment is marked so and the admin list shows a refund due. What the provider
// already gave back of the capture is then recorded as any refund is.
export async function settle(db: DB, row: Payment, capture: Capture): Promise<SettleOutcome> {
  const outcome = await settleCapture(db, row, capture);
  if (!capture.refundedCents) return outcome;
  const { captureId, refundedCents } = capture;
  const refund = await refundCapture(db, providerOf(row), captureId, refundedCents);
  return refund === "refunded" ? refund : outcome;
}

async function settleCapture(db: DB, row: Payment, capture: Capture): Promise<SettleOutcome> {
  // A registration written to between reading it and the batch refuses the batch (guardedUpdate), so a status worked out
  // from a stale ledger is never saved; the next pass reads again.
  let current = row;
  for (let pass = 0; ; pass += 1) {
    try {
      return await settleOnce(db, current, capture);
    } catch (error) {
      if (!refusedByBatch(error)) throw error;
      if (pass >= 4) throw new PaymentBusyError(row.id);
      // Whatever got in first may have settled it: read the payment again.
      current = (await db.query.payment.findFirst({ where: eq(schema.payment.id, row.id) })) ?? row;
    }
  }
}

async function settleOnce(db: DB, row: Payment, capture: Capture): Promise<SettleOutcome> {
  if (
    row.status === "completed" ||
    row.status === "refunded" ||
    row.status === "duplicate" ||
    row.status === "mismatch"
  ) {
    return "already";
  }
  if (capture.amountCents !== row.amountCents || capture.currency !== row.currency) {
    return markMismatch(db, row, capture);
  }
  const now = new Date();
  const open = and(eq(schema.payment.id, row.id), inArray(schema.payment.status, OPEN));
  // Every registration the payment covers, canceled ones too: the money moved for each of them, and a canceled one shows
  // as paid and to be refunded.
  const covering = await db
    .select()
    .from(schema.registration)
    .where(inArray(schema.registration.id, covered(db, row.id)));
  // What each registration owed when the checkout began is what this payment took for it. When a registration was changed
  // since, so that it now owes another amount, the payment no longer matches what is owed: it is recorded as taken for a
  // different amount, for an organizer to settle, and nothing is marked paid.
  const owed = await linesOf(db, row.id);
  const owing = covering.filter((reg) => reg.status === "active" && dueCentsOf(reg) > 0);
  if (owing.some((reg) => dueCentsOf(reg) !== owed.get(reg.id))) {
    return markMismatch(db, row, capture);
  }
  if (owing.length === 0 && (await paidByAnother(db, row.id, capture.captureId))) {
    // Another attempt (or an organizer) already paid what this one covered: the money moved twice.
    const [marked] = await db
      .update(schema.payment)
      .set({
        status: "duplicate",
        providerCaptureId: capture.captureId,
        completedAt: now,
        ...feeOf(capture),
      })
      .where(open)
      .returning({ id: schema.payment.id });
    if (!marked) return "already";
    logEvent("payment_duplicate", { payment: row.id, provider: row.provider }, { level: "error" });
    return "duplicate";
  }
  // Each registration takes its share as a payment entry. One an organizer already settled (a check recorded while this
  // checkout was open) is overpaid by that share, and its balance goes below zero: the organizers' list shows the amount
  // owed back. The payment's own completed mark is the last statement of the same batch, so no stop leaves entries without
  // it or it without entries.
  const statements: BatchItem<"sqlite">[] = [];
  for (const reg of covering) {
    const entry = {
      kind: "payment" as const,
      amountCents: -(owed.get(reg.id) ?? 0),
      method: PROVIDER_METHOD[providerOf(row)],
      paymentId: row.id,
      providerRef: capture.captureId,
      createdAt: now,
    };
    // A canceled registration is not marked paid (the list shows it as a payment received that an organizer returns), but
    // the money is on its ledger all the same, so what is held and owed back is the whole of what was taken for it.
    const status =
      reg.status === "active"
        ? statusOf(summarize([...(await ledgerOf(db, reg)), entry]), reg.totalCents)
        : reg.paymentStatus;
    statements.push(
      ...guardedUpdate(
        db,
        reg,
        reg.status === "active"
          ? {
              paymentStatus: status,
              paymentMethod: PROVIDER_METHOD[providerOf(row)],
              paymentRef: capture.captureId,
              paidAt: now,
            }
          : {},
      ),
      ...entryWrites(db, reg, [entry]),
      ...(await membershipWrites(db, { ...reg, paymentStatus: status })),
    );
  }
  const results = await db.batch([
    ...(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]),
    db
      .update(schema.payment)
      .set({
        status: "completed",
        providerCaptureId: capture.captureId,
        completedAt: now,
        ...feeOf(capture),
      })
      .where(open)
      .returning({ id: schema.payment.id }),
  ]);
  const done = results[results.length - 1] as Array<{ id: string }>;
  // Idempotent: brings every covered registration's membership in line with what is now recorded.
  await followMemberships(db, row.id);
  if (done.length === 0) return "already";
  // The money moved but a registration it covered is no longer active: the payment stays completed, and the admin
  // list shows the registration as paid and canceled, so an organizer refunds it.
  const [orphan] = await db
    .select({ id: schema.registration.id })
    .from(schema.registration)
    .where(
      and(
        inArray(schema.registration.id, covered(db, row.id)),
        eq(schema.registration.status, "canceled"),
      ),
    )
    .limit(1);
  if (orphan) {
    logEvent("payment_orphan", { payment: row.id, provider: row.provider }, { level: "error" });
    return "orphan";
  }
  return "completed";
}

// True while every registration the attempt covers is still active and owes exactly what the attempt asked of it: all of
// it for an unpaid registration, the difference for a paid one a change made dearer. The attempt may not be captured,
// reused or kept once any line differs (a registration canceled, paid, or changed since).
export async function stillOwed(db: DB, row: Payment) {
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

/** A signed-in person paying for the registrations they made. Every method is the payer's own. */
export function createPayments(db: DB) {
  const mine = async (actor: Actor, paymentId: string) => {
    const row = await db.query.payment.findFirst({ where: eq(schema.payment.id, paymentId) });
    if (!row || row.payerId !== actor.userId) throw new NotFoundError();
    return row;
  };

  // The active registrations the actor made for a meeting that still owe something: all of it while unpaid, only the
  // difference once a change made a paid registration dearer.
  const owing = async (actor: Actor, editionId: string) =>
    (
      await db
        .select({
          id: schema.registration.id,
          totalCents: schema.registration.totalCents,
          balanceCents: schema.registration.balanceCents,
          paymentStatus: schema.registration.paymentStatus,
          currency: schema.registration.currency,
        })
        .from(schema.registration)
        .where(
          and(
            eq(schema.registration.editionId, editionId),
            await controlsWhere(db, actor),
            eq(schema.registration.status, "active"),
            inArray(schema.registration.paymentStatus, ["unpaid", "paid"]),
          ),
        )
    )
      .map((row) => ({ ...row, owedCents: dueCentsOf(row) }))
      .filter((row) => row.owedCents > 0);

  return {
    /** The channel the actor's cart for a meeting would be paid through (a ValidationError for a mixed cart). */
    async channelFor(actor: Actor, editionId: string): Promise<PaymentChannel> {
      const due = await owing(actor, editionId);
      if (due.length === 0) throw new ValidationError("There is nothing to pay.");
      return channelIn(
        db,
        editionId,
        due.map((row) => row.id),
      );
    },

    /**
     * Starts a checkout for every unpaid registration the actor made for a meeting. The amount is summed here and
     * handed to `open`, which asks the provider for a checkout of exactly that; nothing about it comes from the form.
     * An earlier attempt that was never finished is closed, so two attempts can never both be captured.
     */
    async start(
      actor: Actor,
      editionId: string,
      open: (quote: CheckoutQuote) => Promise<Checkout & { provider: PaymentProviderId }>,
    ) {
      const due = await owing(actor, editionId);
      if (due.length === 0) throw new ValidationError("There is nothing to pay.");
      const currency = due[0].currency;
      if (due.some((row) => row.currency !== currency)) {
        throw new ValidationError("These registrations cannot be paid together. Ask an organizer.");
      }
      // Money already taken for one of them: a payment completed (or was taken for another amount) and the registration
      // does not show it, as when it was canceled and brought back. Paying again would charge twice. A paid registration
      // is accounted for by its completed payments, so only an amount that differed counts for it.
      const unpaidIds = due.filter((row) => row.paymentStatus === "unpaid").map((row) => row.id);
      const paidIds = due.filter((row) => row.paymentStatus === "paid").map((row) => row.id);
      if (
        (await moneyBehind(db, unpaidIds)).size > 0 ||
        (await moneyBehind(db, paidIds, ["mismatch"])).size > 0
      ) {
        throw new ValidationError(
          "A payment for one of these registrations was already received. Ask an organizer to check it, so you are not charged twice.",
        );
      }
      // An earlier attempt whose capture is not settled may have taken the money already. The caller asks the provider
      // about every open attempt before it comes here (checkout.server.ts), so one still pending is pending there too.
      const [waiting] = await db
        .select({ id: schema.payment.id })
        .from(schema.payment)
        .where(
          and(
            eq(schema.payment.payerId, actor.userId),
            eq(schema.payment.status, "pending"),
            inArray(
              schema.payment.id,
              db
                .select({ id: schema.paymentRegistration.paymentId })
                .from(schema.paymentRegistration)
                .where(
                  inList(
                    schema.paymentRegistration.registrationId,
                    due.map((row) => row.id),
                  ),
                ),
            ),
          ),
        )
        .limit(1);
      if (waiting) throw new ValidationError(STILL_CONFIRMING);
      const id = crypto.randomUUID();
      const amountCents = due.reduce((sum, row) => sum + row.owedCents, 0);
      const channel = await channelIn(
        db,
        editionId,
        due.map((row) => row.id),
      );
      const opened = await open({
        paymentId: id,
        channel,
        amountCents,
        currency,
        count: due.length,
      });
      // The provider that answered is the one the cart is for: the Test Payment only for a test meeting's pretend fees,
      // and never the live provider for them. Checked again here because a wrong one would be money, or a pretend row.
      if ((opened.provider === "test") !== (channel === "test")) {
        throw new ValidationError("This payment cannot be taken that way.");
      }
      const test = (await isTestMeeting(db, editionId)) || false;

      const lines = due.map((row) => ({
        paymentId: id,
        registrationId: row.id,
        amountCents: row.owedCents,
      }));
      await runBatch(db, [
        giveUp(
          db,
          and(eq(schema.payment.payerId, actor.userId), eq(schema.payment.editionId, editionId)),
        ),
        db.insert(schema.payment).values({
          id,
          editionId,
          payerId: actor.userId,
          provider: storedProvider(opened.provider),
          pretend: opened.provider === "test",
          isTest: test,
          providerOrderId: opened.orderId,
          amountCents,
          currency,
        }),
        // D1 takes 100 bound values a statement.
        ...chunked(lines, rowsPerInsert(3)).map((part) =>
          db.insert(schema.paymentRegistration).values(part),
        ),
      ]);
      return { id, amountCents, currency, approveUrl: opened.approveUrl };
    },

    /**
     * Read before taking the money. "ready" only while the attempt is open and still matches what is owed: a
     * registration canceled, paid by hand or added to a newer attempt since makes it "stale", and it is closed.
     */
    async forCapture(actor: Actor, paymentId: string) {
      const row = await mine(actor, paymentId);
      if (row.status === "completed" || row.status === "refunded" || row.status === "duplicate") {
        return { payment: row, state: "done" as const };
      }
      if (row.status === "mismatch") return { payment: row, state: "review" as const };
      if (row.status === "failed") return { payment: row, state: "stale" as const };
      if (!(await stillOwed(db, row))) {
        // A capture already tried may have taken the money: the provider is asked (checkout.server.ts), not the payer.
        if (row.status === "pending") return { payment: row, state: "waiting" as const };
        await giveUp(db, eq(schema.payment.id, row.id));
        return { payment: row, state: "stale" as const };
      }
      return { payment: row, state: "ready" as const };
    },

    /**
     * The actor's attempts for a meeting that have not ended, for the check a new checkout makes first. `current`
     * marks one that is for exactly what the actor owes now, so the payer can go back to it instead of a new one.
     */
    async openFor(actor: Actor, editionId: string) {
      const rows = await db
        .select()
        .from(schema.payment)
        .where(
          and(
            eq(schema.payment.payerId, actor.userId),
            eq(schema.payment.editionId, editionId),
            inArray(schema.payment.status, ["created", "pending"]),
          ),
        )
        .orderBy(desc(schema.payment.createdAt))
        .limit(CHECKED_PER_RUN);
      if (rows.length === 0) return [];
      const owed = new Map((await owing(actor, editionId)).map((row) => [row.id, row.owedCents]));
      return Promise.all(
        rows.map(async (row) => {
          const lines = await db
            .select()
            .from(schema.paymentRegistration)
            .where(eq(schema.paymentRegistration.paymentId, row.id));
          const current =
            lines.length === owed.size &&
            lines.every((line) => owed.get(line.registrationId) === line.amountCents);
          return { ...row, current };
        }),
      );
    },

    async complete(actor: Actor, paymentId: string, capture: Capture) {
      return settle(db, await mine(actor, paymentId), capture);
    },

    /** A capture was tried and its answer is not known: the money may have moved, so no second checkout starts yet. */
    async markPending(actor: Actor, paymentId: string) {
      const row = await mine(actor, paymentId);
      await db
        .update(schema.payment)
        .set({ status: "pending" })
        // Also an attempt closed while its capture was on the way: the scheduled check then asks about it.
        .where(and(eq(schema.payment.id, row.id), inArray(schema.payment.status, OPEN)));
    },

    /** The payer backed out before anything was taken. A pending attempt stays: its money may have moved. */
    async markFailed(actor: Actor, paymentId: string) {
      const row = await mine(actor, paymentId);
      await giveUp(db, eq(schema.payment.id, row.id));
    },

    /** The provider refused the capture: nothing was taken. Never undoes a completed payment. */
    async markRefused(actor: Actor, paymentId: string) {
      const row = await mine(actor, paymentId);
      await endAttempt(db, eq(schema.payment.id, row.id));
    },
  };
}
