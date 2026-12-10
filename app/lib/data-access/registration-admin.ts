import { and, asc, eq } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { PAYMENT_METHODS, PAYMENT_REF_MAX, type PaymentMethod } from "../vocab";
import {
  type Actor,
  clipText,
  type DB,
  ForbiddenError,
  isAdmin,
  runsRegistrations,
  NotFoundError,
  runBatch,
  ValidationError,
} from "./core";
import { deadlinePassed } from "../format";
import { membershipWrites } from "./membership";
import { moneyBehind, PROVIDER_METHOD } from "./payment-flags";
import { balanceCentsOf, paidCentsOf } from "../registration-money";

type Registration = typeof schema.registration.$inferSelect;
type Category = typeof schema.registrationCategory.$inferSelect;

// A change to a registration and what it does to the person's membership, as one batch.
export async function saveRegistration(
  db: DB,
  row: Registration,
  changes: Partial<typeof schema.registration.$inferInsert>,
) {
  // A cancellation keeps its time, which decides whether the fee is refunded; bringing it back clears it.
  const patch =
    changes.status && changes.status !== row.status && !("canceledAt" in changes)
      ? { ...changes, canceledAt: changes.status === "canceled" ? new Date() : null }
      : changes;
  const next = { ...row, ...patch } as Registration;
  await runBatch(db, [
    db.update(schema.registration).set(patch).where(eq(schema.registration.id, row.id)),
    ...(await membershipWrites(db, next)),
  ]);
}

/** Whether a registration was canceled after the no-refund date it carries. */
function pastRefundDeadline(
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
const PAID_ONLINE =
  "This registration was paid online. Refund it in PayPal first; it is marked refunded here when PayPal reports the refund.";

/** What an organizer does with a meeting's registrations: the list, payments recorded by hand, status and check-in. */
export function createRegistrationAdmin(
  db: DB,
  taken: (fee: Pick<Category, "id" | "kind">) => Promise<number>,
) {
  // Only the items of the rows asked for, in one bound parameter.
  const withItems = async (rows: Registration[]) => {
    if (rows.length === 0) return [];
    const items = await db
      .select()
      .from(schema.registrationItem)
      .where(
        inList(
          schema.registrationItem.registrationId,
          rows.map((row) => row.id),
        ),
      );
    return rows.map((row) => ({
      ...row,
      items: items.filter((item) => item.registrationId === row.id),
    }));
  };

  const mustManage = async (actor: Actor, registrationId: string) => {
    const row = await db.query.registration.findFirst({
      where: eq(schema.registration.id, registrationId),
    });
    if (!row) throw new NotFoundError();
    if (!runsRegistrations(actor, row.editionId)) throw new ForbiddenError();
    return row;
  };

  return {
    async listForEdition(actor: Actor, editionId: string) {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      const rows = await db
        .select()
        .from(schema.registration)
        .where(eq(schema.registration.editionId, editionId))
        .orderBy(asc(schema.registration.lastName), asc(schema.registration.firstName));
      // Canceled while a payment for it was in flight: the money was taken but the row never became paid.
      const orphans = await db
        .select({ id: schema.registration.id })
        .from(schema.registration)
        .innerJoin(
          schema.paymentRegistration,
          eq(schema.paymentRegistration.registrationId, schema.registration.id),
        )
        .innerJoin(schema.payment, eq(schema.payment.id, schema.paymentRegistration.paymentId))
        .where(
          and(
            eq(schema.registration.editionId, editionId),
            eq(schema.registration.status, "canceled"),
            eq(schema.registration.paymentStatus, "unpaid"),
            eq(schema.payment.status, "completed"),
          ),
        );
      const orphaned = new Set(orphans.map((o) => o.id));
      // Charged twice: a second capture landed on a registration another payment had already paid (payment_duplicate).
      const twice = await db
        .select({ id: schema.paymentRegistration.registrationId })
        .from(schema.paymentRegistration)
        .innerJoin(schema.payment, eq(schema.payment.id, schema.paymentRegistration.paymentId))
        .where(
          and(eq(schema.payment.editionId, editionId), eq(schema.payment.status, "duplicate")),
        );
      const paidTwice = new Set(twice.map((o) => o.id));
      // Money taken for a registration that is not shown as paid: a completed payment behind an unpaid row (a canceled
      // one is the refund-due case above), or a capture for an amount other than the one owed.
      // A paid one is accounted for by its completed payments: only a capture for another amount (a balance paid for the
      // wrong sum) is shown for it.
      const ids = (status: Registration["paymentStatus"]) =>
        rows.filter((row) => row.paymentStatus === status).map((row) => row.id);
      const behind = new Map([
        ...(await moneyBehind(db, ids("unpaid"))),
        ...(await moneyBehind(db, ids("paid"), ["mismatch"])),
      ]);
      // Dietary, access and emergency-contact details are for the people who run the meeting: an admin. A chair
      // plans the program and the badges, and does not need them.
      const withheld = isAdmin(actor)
        ? {}
        : { dietary: null, accessNeeds: null, emergencyContact: null };
      return (await withItems(rows)).map((row) => {
        const money = behind.get(row.id);
        return {
          ...row,
          ...withheld,
          paidTwice: paidTwice.has(row.id),
          paidCents: paidCentsOf(row),
          // Still to pay: all of it while unpaid, the difference after a change raised a paid registration's total.
          balanceCents: row.status === "active" ? balanceCentsOf(row) : 0,
          // Paid money a change took past the new total, to be returned by hand (never the fee kept after the refund date).
          refundOwedCents: row.status === "active" ? row.refundDueCents : 0,
          // Paid and then canceled by the refund deadline, or canceled before a payment finished: money is owed back.
          refundDue:
            row.status === "canceled" &&
            (orphaned.has(row.id) || (row.paymentStatus === "paid" && !pastRefundDeadline(row))),
          // Paid, then canceled after the deadline the person agreed to: the fee is kept.
          feeKept:
            row.status === "canceled" &&
            !orphaned.has(row.id) &&
            row.paymentStatus === "paid" &&
            pastRefundDeadline(row),
          // "Payment received, check this registration": what was taken, or that its amount differs from what is owed.
          paymentReceived:
            money && !orphaned.has(row.id)
              ? {
                  // What was taken, and, when that is not what was owed, what was owed.
                  amountCents:
                    money.status === "mismatch"
                      ? (money.capturedCents ?? money.paymentCents)
                      : money.lineCents,
                  owedCents: money.status === "mismatch" ? money.paymentCents : null,
                }
              : null,
        };
      });
    },

    /** An organizer records a payment taken outside the site (a check, an invoice) or one made at the desk. */
    async markPaid(
      actor: Actor,
      registrationId: string,
      input: { method: PaymentMethod; ref?: string | null },
    ) {
      const row = await mustManage(actor, registrationId);
      if (!PAYMENT_METHODS.includes(input.method)) {
        throw new ValidationError("Choose how it was paid.");
      }
      const money = (await moneyBehind(db, [row.id])).get(row.id);
      if (money?.status === "completed") {
        // Paid online and nothing left to pay: nothing to record by hand.
        if (row.paymentStatus !== "unpaid" && balanceCentsOf(row) === 0) {
          throw new ValidationError(PAID_ONLINE);
        }
        // A payment already taken for it that covers it: the registration takes that payment, not a second record.
        if (row.paymentStatus === "unpaid" && money.lineCents >= row.totalCents) {
          await saveRegistration(db, row, {
            paymentStatus: "paid",
            paymentMethod: PROVIDER_METHOD[money.provider],
            paymentRef: money.captureId,
            paidAt: money.completedAt ?? new Date(),
            paidCents: row.totalCents,
          });
          return;
        }
      }
      // What was received now is what the registration costs: the whole of it, or the balance left after a change.
      await saveRegistration(db, row, {
        paymentStatus: "paid",
        paymentMethod: input.method,
        paymentRef: clipText(input.ref, PAYMENT_REF_MAX),
        paidAt: new Date(),
        // Never less than was already received: a change may have left more paid than the total, owed back.
        paidCents: Math.max(paidCentsOf(row), row.totalCents),
      });
    },

    async setPayment(
      actor: Actor,
      registrationId: string,
      paymentStatus: "unpaid" | "refunded" | "waived",
    ) {
      const row = await mustManage(actor, registrationId);
      // A registration paid online is not undone by hand: its payment record would stay completed.
      if (row.paymentStatus === "paid") {
        const money = (await moneyBehind(db, [row.id])).get(row.id);
        if (money?.status === "completed") throw new ValidationError(PAID_ONLINE);
      }
      await saveRegistration(db, row, {
        paymentStatus,
        // Nothing is held in any of the three, and nothing is owed back.
        paidCents: 0,
        refundDueCents: 0,
        // Marked not paid again: how and when it was paid goes with it, so no old check number is left on the row.
        ...(paymentStatus === "unpaid"
          ? { paidAt: null, paymentMethod: null, paymentRef: null }
          : {}),
      });
    },

    async setStatus(actor: Actor, registrationId: string, status: "active" | "canceled") {
      const row = await mustManage(actor, registrationId);
      const patch: Partial<typeof schema.registration.$inferInsert> = { status };
      // Bringing a canceled registration back takes a place again, so a fee that has since filled refuses it.
      if (status === "active" && row.status === "canceled") {
        const lines = [
          { id: row.categoryId, quantity: 1 },
          ...(await db
            .select()
            .from(schema.registrationItem)
            .where(eq(schema.registrationItem.registrationId, row.id))),
        ].map((line) => ({
          id: "categoryId" in line ? line.categoryId : line.id,
          quantity: line.quantity,
        }));
        const fees = await db
          .select()
          .from(schema.registrationCategory)
          .where(eq(schema.registrationCategory.editionId, row.editionId));
        for (const line of lines) {
          const fee = fees.find((f) => f.id === line.id);
          if (fee?.capacity != null && (await taken(fee)) + line.quantity > fee.capacity) {
            throw new ValidationError(
              `${fee.label} is full, so this registration cannot come back. Raise the limit first, or cancel someone else.`,
            );
          }
        }
        // It was canceled after a payment for it completed: it comes back paid when that payment covers it, so the
        // payer is not asked to pay again. When it does not cover it, the organizer's list shows the payment received.
        const money = (await moneyBehind(db, [row.id])).get(row.id);
        if (
          row.paymentStatus === "unpaid" &&
          money?.status === "completed" &&
          money.lineCents >= row.totalCents
        ) {
          Object.assign(patch, {
            paymentStatus: "paid" as const,
            paymentMethod: PROVIDER_METHOD[money.provider],
            paymentRef: money.captureId,
            paidAt: money.completedAt ?? new Date(),
            paidCents: row.totalCents,
          });
        }
      }
      await saveRegistration(db, row, patch);
    },

    /** Checks a registration of this meeting in (or undoes it). Only an active registration arrives: a canceled one is refused. */
    async checkIn(actor: Actor, editionId: string, registrationId: string, here: boolean) {
      const row = await mustManage(actor, registrationId);
      if (row.editionId !== editionId) throw new NotFoundError();
      if (here && row.status !== "active") {
        throw new ValidationError("This registration is canceled, so it cannot be checked in.");
      }
      await db
        .update(schema.registration)
        .set({ checkedInAt: here ? new Date() : null })
        .where(eq(schema.registration.id, registrationId));
    },
  };
}
