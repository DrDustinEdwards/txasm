import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { BUYER_FAVOR, type PaymentAttemptStatus, type PaymentMethod } from "../vocab";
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
// an organizer, and the money an organizer recorded by hand (a check, an invoice, cash). Read-only except that an admin
// marks a stranger event handled.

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
  /** A resolved case of the payment no organizer has handled yet: the one "mark handled" is posted for. */
  waitingCaseId: string | null;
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

const NO_FLAGS: PaymentFlags = {
  mismatch: false,
  duplicate: false,
  orphan: false,
  unassignedRefundCents: 0,
  unreported: false,
  waitingCaseId: null,
  dispute: null,
};

// How markPaid notes the number typed with a payment.
const REF_NOTE = "Check or invoice number ";

/**
 * The money organizers recorded by hand, one row for each payment entry that names no online payment and still stands.
 * A reversal takes back the newest first, and what was returned by hand is shown on the newest that can hold it.
 */
async function byHand(db: DB, editionId: string) {
  const entries = await db
    .select({
      registrationId: schema.registrationEntry.registrationId,
      kind: schema.registrationEntry.kind,
      amountCents: schema.registrationEntry.amountCents,
      currency: schema.registrationEntry.currency,
      method: schema.registrationEntry.method,
      note: schema.registrationEntry.note,
      createdAt: schema.registrationEntry.createdAt,
      firstName: schema.registration.firstName,
      lastName: schema.registration.lastName,
      email: schema.registration.email,
      categoryLabel: schema.registration.categoryLabel,
      paymentRef: schema.registration.paymentRef,
    })
    .from(schema.registrationEntry)
    .innerJoin(
      schema.registration,
      eq(schema.registration.id, schema.registrationEntry.registrationId),
    )
    .where(
      and(
        eq(schema.registrationEntry.editionId, editionId),
        isNull(schema.registrationEntry.paymentId),
        inArray(schema.registrationEntry.kind, ["payment", "refund"]),
      ),
    )
    .orderBy(schema.registrationEntry.createdAt);
  const ids = [...new Set(entries.map((entry) => entry.registrationId))];
  return ids.flatMap((id) => {
    const paid: Array<{ entry: (typeof entries)[number]; gross: number; refunded: number }> = [];
    for (const entry of entries.filter((e) => e.registrationId === id)) {
      if (entry.kind === "payment" && entry.amountCents < 0) {
        paid.push({ entry, gross: -entry.amountCents, refunded: 0 });
        continue;
      }
      let left = entry.amountCents;
      for (const lot of [...paid].reverse()) {
        if (entry.kind === "payment") {
          const back = Math.min(left, lot.gross);
          lot.gross -= back;
          left -= back;
        } else {
          const back = Math.max(0, Math.min(left, lot.gross - lot.refunded));
          lot.refunded += back;
          left -= back;
        }
      }
    }
    const standing = paid.filter((lot) => lot.gross > 0);
    return standing.map(({ entry, gross, refunded }, i) => ({
      id: i === 0 ? `hand-${id}` : `hand-${id}-${i + 1}`,
      status: "completed" as PaymentAttemptStatus,
      byHand: entry.method ?? ("other" as PaymentMethod),
      provider: null,
      pretend: false,
      isTest: false,
      captureId: entry.note?.startsWith(REF_NOTE)
        ? entry.note.slice(REF_NOTE.length)
        : standing.length === 1
          ? entry.paymentRef
          : null,
      currency: entry.currency,
      amountCents: gross,
      capturedCents: gross,
      feeCents: 0,
      netCents: gross,
      refundedCents: Math.min(gross, refunded),
      completedAt: entry.createdAt,
      createdAt: entry.createdAt,
      payerName: `${entry.firstName} ${entry.lastName}`.trim(),
      payerEmail: entry.email,
      covers: [`${entry.lastName}, ${entry.firstName} (${entry.categoryLabel})`],
      grossCents: gross,
      refundedTotalCents: Math.min(gross, refunded),
      taken: true,
      flags: NO_FLAGS,
      flagged: false,
    }));
  });
}

export function createPaymentList(db: DB) {
  return {
    /** Every payment for a meeting, newest first, for its chairs, the officers with Registrations and Payments, and admins. */
    async list(actor: Actor, editionId: string) {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      // The four reads of the meeting run side by side rather than one trip after another.
      const [payments, lines, refundRows, disputeRows, handRows] = await Promise.all([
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
        byHand(db, editionId),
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
      const online = payments.map((p) => {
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
          waitingCaseId:
            (cases.get(p.id) ?? []).find((d) => d.resolvedAt !== null && d.handledAt === null)
              ?.id ?? null,
          dispute: disputes.get(p.id) ?? null,
        };
        return {
          ...p,
          byHand: null as PaymentMethod | null,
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
      const paidOn = (row: { completedAt: Date | null; createdAt: Date }) =>
        (row.completedAt ?? row.createdAt).getTime();
      return [...online, ...handRows].sort((a, b) => paidOn(b) - paidOn(a));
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
