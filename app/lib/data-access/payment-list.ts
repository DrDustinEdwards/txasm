import { and, desc, eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { PaymentAttemptStatus } from "../vocab";
import { refundEntriesByPayment } from "./registration-save";
import {
  type Actor,
  type DB,
  ForbiddenError,
  isAdmin,
  NotFoundError,
  runsRegistrations,
} from "./core";

// The treasurer's view of a meeting's money: every payment with what PayPal took and kept, what went back, and what needs
// an organizer. Read-only except that an admin marks a stranger event handled.

// Statuses that took money, or may have: the list's default. The rest are attempts that never reached a capture.
const NOT_TAKEN: PaymentAttemptStatus[] = ["created", "failed"];

export interface PaymentFlags {
  mismatch: boolean;
  duplicate: boolean;
  /** Completed, and a registration it covered was canceled before it finished: a refund is due. */
  orphan: boolean;
  /** Refunded at PayPal and not yet written to any registration's ledger. */
  unassignedRefundCents: number;
  /** The latest dispute or reversal on it. */
  dispute: {
    kind: "dispute" | "reversal";
    status: string;
    outcome: string | null;
    open: boolean;
    returnedCents: number;
  } | null;
}

export function createPaymentList(db: DB) {
  return {
    /** Every payment for a meeting, newest first, for its chairs, the officers with Registrations and Payments, and admins. */
    async list(actor: Actor, editionId: string) {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      const payments = await db
        .select({
          id: schema.payment.id,
          status: schema.payment.status,
          provider: schema.payment.provider,
          captureId: schema.payment.providerCaptureId,
          currency: schema.payment.currency,
          amountCents: schema.payment.amountCents,
          capturedCents: schema.payment.capturedCents,
          feeCents: schema.payment.feeCents,
          netCents: schema.payment.netCents,
          refundedCents: schema.payment.refundedCents,
          completedAt: schema.payment.completedAt,
          createdAt: schema.payment.createdAt,
          payerName: schema.user.name,
          payerEmail: schema.user.email,
        })
        .from(schema.payment)
        .innerJoin(schema.user, eq(schema.user.id, schema.payment.payerId))
        .where(eq(schema.payment.editionId, editionId))
        .orderBy(desc(sql`coalesce(${schema.payment.completedAt}, ${schema.payment.createdAt})`));
      const lines = await db
        .select({
          paymentId: schema.paymentRegistration.paymentId,
          firstName: schema.registration.firstName,
          lastName: schema.registration.lastName,
          categoryLabel: schema.registration.categoryLabel,
          status: schema.registration.status,
          paymentStatus: schema.registration.paymentStatus,
        })
        .from(schema.paymentRegistration)
        .innerJoin(schema.payment, eq(schema.payment.id, schema.paymentRegistration.paymentId))
        .innerJoin(
          schema.registration,
          eq(schema.registration.id, schema.paymentRegistration.registrationId),
        )
        .where(eq(schema.payment.editionId, editionId))
        .orderBy(schema.registration.lastName, schema.registration.firstName);
      const assigned = new Map(
        (await refundEntriesByPayment(db, editionId)).map((row) => [
          row.paymentId,
          Number(row.cents),
        ]),
      );
      const disputes = new Map<string, NonNullable<PaymentFlags["dispute"]>>();
      for (const d of await db
        .select()
        .from(schema.paymentDispute)
        .where(eq(schema.paymentDispute.editionId, editionId))
        .orderBy(schema.paymentDispute.updatedAt)) {
        disputes.set(d.paymentId, {
          kind: d.kind,
          status: d.status,
          outcome: d.outcome,
          open: d.resolvedAt === null,
          returnedCents: d.returnedCents,
        });
      }
      return payments.map((p) => {
        const covers = lines.filter((line) => line.paymentId === p.id);
        const took = !NOT_TAKEN.includes(p.status) && p.status !== "pending";
        const gross = took ? (p.capturedCents ?? p.amountCents) : null;
        const flags: PaymentFlags = {
          mismatch: p.status === "mismatch",
          duplicate: p.status === "duplicate",
          orphan:
            p.status === "completed" &&
            covers.some((line) => line.status === "canceled" && line.paymentStatus === "unpaid"),
          unassignedRefundCents:
            p.status === "completed" ? Math.max(0, p.refundedCents - (assigned.get(p.id) ?? 0)) : 0,
          dispute: disputes.get(p.id) ?? null,
        };
        return {
          ...p,
          covers: covers.map(
            (line) => `${line.lastName}, ${line.firstName} (${line.categoryLabel})`,
          ),
          grossCents: gross,
          // A payment refunded in full shows the whole of what it took as refunded.
          refundedTotalCents:
            p.status === "refunded" ? Math.max(p.refundedCents, gross ?? 0) : p.refundedCents,
          taken: p.status !== "created" && p.status !== "failed",
          flags,
          flagged:
            flags.mismatch ||
            flags.duplicate ||
            flags.orphan ||
            flags.unassignedRefundCents > 0 ||
            flags.dispute !== null,
        };
      });
    },

    /** Verified events that matched no payment: an admin's, since they belong to no meeting. Unhandled first. */
    async unmatched(actor: Actor) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      return db
        .select()
        .from(schema.unmatchedPaymentEvent)
        .orderBy(
          sql`${schema.unmatchedPaymentEvent.handledAt} IS NOT NULL`,
          desc(schema.unmatchedPaymentEvent.receivedAt),
        )
        .limit(100);
    },

    /** An admin says an unmatched event was looked into. Once: a second mark keeps the first's time and name. */
    async markHandled(actor: Actor, id: string) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const [found] = await db
        .select({ id: schema.unmatchedPaymentEvent.id })
        .from(schema.unmatchedPaymentEvent)
        .where(eq(schema.unmatchedPaymentEvent.id, id));
      if (!found) throw new NotFoundError();
      await db
        .update(schema.unmatchedPaymentEvent)
        .set({ handledAt: new Date(), handledById: actor.userId })
        .where(
          and(
            eq(schema.unmatchedPaymentEvent.id, id),
            sql`${schema.unmatchedPaymentEvent.handledAt} IS NULL`,
          ),
        );
    },
  };
}
