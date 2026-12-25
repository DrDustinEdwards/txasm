import { and, desc, eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { BUYER_FAVOR, type PaymentAttemptStatus } from "../vocab";
import { needsAttention, pickCase, stillBehind } from "./payment-flags";
import { refundEntriesByPayment } from "./registration-save";
import {
  type Actor,
  type DB,
  ForbiddenError,
  isAdmin,
  NotFoundError,
  runsRegistrations,
  ValidationError,
} from "./core";

// The treasurer's view of a meeting's money: every payment with what PayPal took and kept, what went back, and what needs
// an organizer. Read-only except that an admin marks a stranger event handled.

// Attempts that took no money, or none that the provider has confirmed; the rest are the list's default.
const NOT_TAKEN: PaymentAttemptStatus[] = ["created", "pending", "failed"];

export interface PaymentFlags {
  mismatch: boolean;
  duplicate: boolean;
  /** Completed, and a registration it covered was canceled before it finished: a refund is due. */
  orphan: boolean;
  /** Refunded at PayPal and not yet written to any registration's ledger. */
  unassignedRefundCents: number;
  /** A case was decided for the payer and PayPal gave no amount returned, and no organizer has handled it: check PayPal. */
  unreported: boolean;
  /** The dispute or reversal on it that needs an organizer (else the newest one): see pickCase. */
  dispute: {
    id: string;
    kind: "dispute" | "reversal";
    /** Marked handled by an organizer. */
    handled: boolean;
    /** Open, or resolved and not yet handled: what keeps the payment under Needs Attention. */
    attention: boolean;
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
      // The four reads of the meeting run side by side rather than one trip after another.
      const [payments, lines, refundRows, disputeRows] = await Promise.all([
        db
          .select({
            id: schema.payment.id,
            status: schema.payment.status,
            provider: schema.payment.provider,
            pretend: schema.payment.pretend,
            isTest: schema.payment.isTest,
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
          .orderBy(desc(sql`coalesce(${schema.payment.completedAt}, ${schema.payment.createdAt})`)),
        db
          .select({
            paymentId: schema.paymentRegistration.paymentId,
            firstName: schema.registration.firstName,
            lastName: schema.registration.lastName,
            categoryLabel: schema.registration.categoryLabel,
            status: schema.registration.status,
            paymentStatus: schema.registration.paymentStatus,
            behind: stillBehind,
          })
          .from(schema.paymentRegistration)
          .innerJoin(schema.payment, eq(schema.payment.id, schema.paymentRegistration.paymentId))
          .innerJoin(
            schema.registration,
            eq(schema.registration.id, schema.paymentRegistration.registrationId),
          )
          .where(eq(schema.payment.editionId, editionId))
          .orderBy(schema.registration.lastName, schema.registration.firstName),
        refundEntriesByPayment(db, editionId),
        db
          .select()
          .from(schema.paymentDispute)
          .where(eq(schema.paymentDispute.editionId, editionId))
          .orderBy(schema.paymentDispute.updatedAt),
      ]);
      const assigned = new Map(refundRows.map((row) => [row.paymentId, Number(row.cents)]));
      const cases = new Map<string, Array<typeof schema.paymentDispute.$inferSelect>>();
      for (const d of disputeRows) {
        cases.set(d.paymentId, [...(cases.get(d.paymentId) ?? []), d]);
      }
      const disputes = new Map<string, NonNullable<PaymentFlags["dispute"]>>();
      for (const [paymentId, own] of cases) {
        const d = pickCase(own);
        if (!d) continue;
        disputes.set(paymentId, {
          id: d.id,
          kind: d.kind,
          status: d.status,
          outcome: d.outcome,
          open: d.resolvedAt === null,
          handled: d.handledAt !== null,
          attention: needsAttention(d),
          returnedCents: d.returnedCents,
        });
      }
      return payments.map((p) => {
        const covers = lines.filter((line) => line.paymentId === p.id);
        const took = !NOT_TAKEN.includes(p.status);
        const gross = took ? (p.capturedCents ?? p.amountCents) : null;
        const flags: PaymentFlags = {
          mismatch: p.status === "mismatch",
          duplicate: p.status === "duplicate",
          orphan:
            p.status === "completed" &&
            covers.some(
              (line) =>
                line.status === "canceled" && line.paymentStatus === "unpaid" && line.behind,
            ),
          unassignedRefundCents:
            p.status === "completed" ? Math.max(0, p.refundedCents - (assigned.get(p.id) ?? 0)) : 0,
          unreported: (cases.get(p.id) ?? []).some(
            (d) =>
              d.outcome === BUYER_FAVOR &&
              d.returnedCents === 0 &&
              d.resolvedAt !== null &&
              d.handledAt === null,
          ),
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
          taken: took,
          flags,
          flagged:
            flags.mismatch ||
            flags.duplicate ||
            flags.orphan ||
            flags.unassignedRefundCents > 0 ||
            flags.unreported ||
            flags.dispute?.attention === true,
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

    /** An organizer of the meeting says the payment's resolved disputes and reversals were dealt with: they stop needing attention. */
    async handleDispute(actor: Actor, id: string) {
      const found = await db.query.paymentDispute.findFirst({
        where: eq(schema.paymentDispute.id, id),
      });
      if (!found) throw new NotFoundError();
      if (!runsRegistrations(actor, found.editionId)) throw new ForbiddenError();
      if (found.resolvedAt === null) {
        throw new ValidationError(
          "An open dispute is answered in PayPal; mark it handled once it is resolved.",
        );
      }
      // Every resolved case of the payment that is still waiting: the button is for the payment's money, not one case.
      await db
        .update(schema.paymentDispute)
        .set({ handledAt: new Date(), handledById: actor.userId })
        .where(
          and(
            eq(schema.paymentDispute.paymentId, found.paymentId),
            sql`${schema.paymentDispute.resolvedAt} IS NOT NULL`,
            sql`${schema.paymentDispute.handledAt} IS NULL`,
          ),
        );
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
