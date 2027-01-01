import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { PAYMENT_METHODS, PAYMENT_REF_MAX, type PaymentMethod } from "../vocab";
import {
  type Actor,
  clipText,
  type DB,
  ForbiddenError,
  isAdmin,
  isChair,
  runsRegistrations,
  NotFoundError,
  ValidationError,
} from "./core";
import { disputedRegistrations, moneyBehind, PROVIDER_METHOD } from "./payment-flags";
import {
  dueCentsOf,
  heldOfPayment,
  owedBackCentsOf,
  refundOwedCentsOf,
  REFUND_WAIVER_NOTE,
  statusOf,
  summarize,
} from "../registration-money";
import { wantedUnits } from "./registration-change-types";
import { heldPayments, refundFlags } from "./registration-refund-flags";
import {
  CHANGED_MEANWHILE,
  type EntryInput,
  ledgerOf,
  paymentReversals,
  summariesForEdition,
} from "./registration-ledger";
import {
  PAID_ONLINE,
  pastRefundDeadline,
  saveRegistration,
  statusEntry,
  unassignedRefunds,
} from "./registration-save";

type Registration = typeof schema.registration.$inferSelect;
type Category = typeof schema.registrationCategory.$inferSelect;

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

  // `seen` is the revision the organizer's page showed: a form sent twice, or from an old page, is refused.
  const mustManage = async (actor: Actor, registrationId: string, seen?: string) => {
    const row = await db.query.registration.findFirst({
      where: eq(schema.registration.id, registrationId),
    });
    if (!row) throw new NotFoundError();
    if (!runsRegistrations(actor, row.editionId)) throw new ForbiddenError();
    if (seen !== undefined && row.revision !== seen) throw new ValidationError(CHANGED_MEANWHILE);
    return row;
  };

  return {
    /** Refuses a registration posted from another meeting's page. */
    async requireInEdition(actor: Actor, editionId: string, registrationId: string) {
      if ((await mustManage(actor, registrationId)).editionId !== editionId) {
        throw new NotFoundError();
      }
    },

    /** When each of a meeting's active registrations was made, oldest first: what the overview's sign-up chart adds up. */
    async signupTimes(actor: Actor, editionId: string): Promise<number[]> {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      const rows = await db
        .select({ at: schema.registration.createdAt })
        .from(schema.registration)
        .where(
          and(
            eq(schema.registration.editionId, editionId),
            eq(schema.registration.status, "active"),
          ),
        )
        .orderBy(asc(schema.registration.createdAt));
      return rows.map((row) => row.at.getTime());
    },

    async listForEdition(actor: Actor, editionId: string) {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      const rows = await db
        .select()
        .from(schema.registration)
        .where(eq(schema.registration.editionId, editionId))
        .orderBy(asc(schema.registration.lastName), asc(schema.registration.firstName));
      const ids = (status: Registration["paymentStatus"]) =>
        rows.filter((row) => row.paymentStatus === status).map((row) => row.id);
      // Every read below needs only the meeting and its rows, so they run side by side: one after another, each was a
      // trip to the database the page waited on.
      const [
        { orphaned, paidTwice },
        disputed,
        behindUnpaid,
        behindPaid,
        money_,
        unassigned,
        forgivenRows,
        withTheirItems,
      ] = await Promise.all([
        refundFlags(db, [editionId]),
        // A dispute or reversal PayPal reported on a payment that covered it.
        disputedRegistrations(db, editionId),
        // Money taken for a registration that is not shown as paid: a completed payment behind an unpaid row (a canceled
        // one is the refund-due case above), or a capture for an amount other than the one owed.
        moneyBehind(db, ids("unpaid")),
        // A paid one is accounted for by its completed payments: only a capture for another amount (a balance paid for
        // the wrong sum) is shown for it.
        moneyBehind(db, ids("paid"), ["mismatch"]),
        summariesForEdition(db, editionId, rows),
        // A refund the provider reports for part of a capture, which no registration's ledger holds yet: shown on the
        // registrations the payment covered until an organizer assigns it.
        unassignedRefunds(db, editionId),
        db
          .select({
            id: schema.registrationEntry.registrationId,
            cents: sql<number>`coalesce(-sum(${schema.registrationEntry.amountCents}), 0)`,
          })
          .from(schema.registrationEntry)
          .where(
            and(
              eq(schema.registrationEntry.editionId, editionId),
              eq(schema.registrationEntry.kind, "waiver"),
              eq(schema.registrationEntry.note, REFUND_WAIVER_NOTE),
            ),
          )
          .groupBy(schema.registrationEntry.registrationId),
        withItems(rows),
      ]);
      const behind = new Map([...behindUnpaid, ...behindPaid]);
      const forgiven = new Map(forgivenRows.map((r) => [r.id, Number(r.cents)]));
      // Dietary and access needs are for whoever plans the meeting's food and rooms: its chair (an admin counts).
      // The emergency contact is the admins' alone.
      const withheld = {
        ...(isChair(actor, editionId) ? {} : { dietary: null, accessNeeds: null }),
        ...(isAdmin(actor) ? {} : { emergencyContact: null }),
      };
      return withTheirItems.map((row) => {
        const taken = behind.get(row.id);
        const late = pastRefundDeadline(row);
        const refundOwedCents = refundOwedCentsOf(
          row,
          money_.get(row.id)?.receivedCents ?? 0,
          late,
        );
        return {
          ...row,
          ...withheld,
          paidTwice: paidTwice.has(row.id),
          dispute: disputed.get(row.id) ?? null,
          // What the ledger holds: money taken less refunds, and what is kept after the refund date.
          paidCents: money_.get(row.id)?.receivedCents ?? 0,
          keptCents: money_.get(row.id)?.keptCents ?? 0,
          // Still to pay: all of it while unpaid, the difference after a change made a paid registration dearer.
          balanceCents: row.status === "active" ? dueCentsOf(row) : 0,
          refundOwedCents,
          // A refund PayPal reports that is not assigned to a registration yet.
          refundNotAssignedCents: unassigned.get(row.id) ?? 0,
          // Price forgiven by a refund recorded for money that was not owed back, so the organizer sees it plainly.
          refundWaivedCents: forgiven.get(row.id) ?? 0,
          // Canceled with money to return.
          refundDue: row.status === "canceled" && (orphaned.has(row.id) || refundOwedCents > 0),
          // Paid, then canceled after the deadline the person agreed to: the fee is kept.
          feeKept: late && !orphaned.has(row.id) && row.paymentStatus === "paid",
          // "Payment received, check this registration": what was taken, or that its amount differs from what is owed.
          paymentReceived:
            taken && !orphaned.has(row.id)
              ? {
                  // What was taken, and, when that is not what was owed, what was owed.
                  amountCents:
                    taken.status === "mismatch"
                      ? (taken.capturedCents ?? taken.paymentCents)
                      : taken.lineCents,
                  owedCents: taken.status === "mismatch" ? taken.paymentCents : null,
                }
              : null,
        };
      });
    },

    /** An organizer records a payment taken outside the site or at the desk. Returns the cents it recorded, if any. */
    async markPaid(
      actor: Actor,
      registrationId: string,
      input: { method: PaymentMethod; ref?: string | null; revision?: string },
    ): Promise<number> {
      const row = await mustManage(actor, registrationId, input.revision);
      if (!PAYMENT_METHODS.includes(input.method)) {
        throw new ValidationError("Choose how it was paid.");
      }
      const money = (await moneyBehind(db, [row.id])).get(row.id);
      if (money?.status === "completed") {
        // Paid online and nothing left to pay: nothing to record by hand.
        if (row.paymentStatus !== "unpaid" && dueCentsOf(row) === 0) {
          throw new ValidationError(PAID_ONLINE);
        }
        // A payment already taken for it that covers it: the registration takes that payment, not a second record.
        if (row.paymentStatus === "unpaid" && money.lineCents >= row.totalCents) {
          await saveRegistration(
            db,
            row,
            {
              paymentMethod: PROVIDER_METHOD[money.provider],
              paymentRef: money.captureId,
              paidAt: money.completedAt ?? new Date(),
            },
            [
              {
                kind: "payment",
                amountCents: -money.lineCents,
                method: PROVIDER_METHOD[money.provider],
                paymentId: money.paymentId,
                providerRef: money.captureId,
              },
            ],
          );
          return money.lineCents;
        }
      }
      // What is received now is what is still owed: the whole of it, or the balance left after a change.
      const owed = dueCentsOf(row);
      if (owed === 0) throw new ValidationError("Nothing is owed for this registration.");
      const ref = clipText(input.ref, PAYMENT_REF_MAX);
      await saveRegistration(
        db,
        row,
        {
          paymentMethod: input.method,
          paymentRef: ref,
          paidAt: new Date(),
        },
        [
          {
            kind: "payment",
            amountCents: -owed,
            method: input.method,
            note: ref ? `Check or invoice number ${ref}` : null,
            actorId: actor.userId,
            actorRole: "organizer",
          },
        ],
      );
      return owed;
    },

    /**
     * Marks a registration not paid (a payment recorded by mistake), refunded (the money was returned: the whole of what
     * is held) or no charge (what is owed is waived). Each writes its entry to the ledger. Money taken online is not
     * undone by hand: its payment record would stay completed. Returns the cents it recorded as refunded.
     */
    async setPayment(
      actor: Actor,
      registrationId: string,
      paymentStatus: "unpaid" | "refunded" | "waived",
    ): Promise<number> {
      const row = await mustManage(actor, registrationId);
      const held = await ledgerOf(db, row);
      const ledger = summarize(held);
      // Paid online, the refund is made in PayPal and then recorded by amount (recordRefund), or arrives by its webhook.
      // Asked whenever the ledger holds a payment, whatever the status shows (partly paid counts).
      if (row.paymentStatus === "paid" || ledger.paymentsCents > 0) {
        const money = (await moneyBehind(db, [row.id])).get(row.id);
        if (money?.status === "completed") throw new ValidationError(PAID_ONLINE);
      }
      const by = { actorId: actor.userId, actorRole: "organizer" as const };
      const entries: EntryInput[] = [];
      if (paymentStatus === "refunded") {
        if (ledger.receivedCents <= 0)
          throw new ValidationError("Nothing is held, so nothing is refunded.");
        entries.push({
          kind: "refund",
          amountCents: ledger.receivedCents,
          note: "Marked refunded",
          ...by,
        });
      } else if (paymentStatus === "waived") {
        // The status is what the ledger says: payments in it make a registration paid, not waived. Take them out first.
        if (ledger.paymentsCents > 0) {
          throw new ValidationError(
            "Payments are recorded for this registration, so it cannot be marked No charge. Mark it not paid first.",
          );
        }
        if (ledger.balanceCents > 0) {
          entries.push({
            kind: "waiver",
            amountCents: -ledger.balanceCents,
            note: "No charge",
            ...by,
          });
        }
      } else {
        // Back to owing the whole total: what was recorded as paid or waived is reversed.
        entries.push(...paymentReversals(held, "Marked not paid", by));
        const waived = summarize([...held, ...entries]).waivedCents;
        if (waived > 0) {
          entries.push({ kind: "waiver", amountCents: waived, note: "Marked not paid", ...by });
        }
      }
      await saveRegistration(
        db,
        row,
        {
          // Worked out from the ledger the entries leave, which is the requested status in every case that is allowed.
          paymentStatus: statusOf(summarize([...held, ...entries]), row.totalCents),
          // Marked not paid again: how and when it was paid goes with it, so no old check number is left on the row.
          ...(paymentStatus === "unpaid"
            ? { paidAt: null, paymentMethod: null, paymentRef: null }
            : {}),
        },
        entries,
      );
      return paymentStatus === "refunded" ? ledger.receivedCents : 0;
    },

    /** The payments a registration still holds money of, so a refund can say which one it returns. */
    async heldPayments(actor: Actor, registrationId: string) {
      return heldPayments(db, await ledgerOf(db, await mustManage(actor, registrationId)));
    },

    /**
     * Records a refund of an amount against a registration, once the treasurer has returned it in the provider's screens
     * (or by check). Partial refunds are what this is for: a student of five who canceled, a paid registration that
     * changed to a cheaper type. Each refund is of one payment (null: money recorded by hand), so the provider's report of
     * it, before or after, is already assigned. The payment is named when more than one still holds money.
     */
    async recordRefund(
      actor: Actor,
      registrationId: string,
      amountCents: number,
      paymentId?: string | null,
      revision?: string,
    ) {
      const row = await mustManage(actor, registrationId, revision);
      const held = await ledgerOf(db, row);
      const ledger = summarize(held);
      if (!Number.isInteger(amountCents) || amountCents <= 0) {
        throw new ValidationError("Enter the amount refunded, more than zero.");
      }
      if (amountCents > ledger.receivedCents) {
        throw new ValidationError("That is more than this registration has paid.");
      }
      const payments = await heldPayments(db, held);
      const against =
        paymentId === undefined && payments.length === 1
          ? payments[0]
          : payments.find((payment) => payment.paymentId === paymentId);
      if (!against) throw new ValidationError("Choose the payment this refund returns.");
      if (amountCents > against.heldCents) {
        throw new ValidationError(
          "That is more than is held from that payment. Record one refund for each payment.",
        );
      }
      // A refund the registration is not owed back leaves it held for less than its price, and it would bill the person
      // again for what was returned: the part not owed back comes off what it owes instead (a waiver), so its balance stays
      // as it was. A canceled registration is not billed, so it records the refund as it is.
      const owedBack = Math.min(owedBackCentsOf(row), ledger.receivedCents);
      const excess = row.status === "active" ? Math.max(0, amountCents - owedBack) : 0;
      const stillHeld = ledger.receivedCents - amountCents > 0;
      await saveRegistration(db, row, {}, [
        {
          kind: "refund",
          amountCents,
          method: against.method,
          paymentId: against.paymentId,
          actorId: actor.userId,
          actorRole: "organizer",
        },
        ...(excess > 0 && stillHeld
          ? [
              {
                kind: "waiver" as const,
                amountCents: -excess,
                note: REFUND_WAIVER_NOTE,
                actorId: actor.userId,
                actorRole: "organizer" as const,
              },
            ]
          : []),
      ]);
    },

    /** Cancels or restores a registration. Returns whether that changed it. */
    async setStatus(actor: Actor, registrationId: string, status: "active" | "canceled") {
      const row = await mustManage(actor, registrationId);
      const patch: Partial<typeof schema.registration.$inferInsert> = { status };
      const limited: Category[] = [];
      const by = { actorId: actor.userId, actorRole: "organizer" as const };
      const adopted: EntryInput[] = [];
      // Bringing a canceled registration back takes a place again, so a fee that has since filled refuses it.
      if (status === "active" && row.status === "canceled") {
        const [{ items }] = await withItems([row]);
        const wanted = wantedUnits([{ categoryId: row.categoryId, quantity: 1 }, ...items]);
        const fees = await db
          .select()
          .from(schema.registrationCategory)
          .where(eq(schema.registrationCategory.editionId, row.editionId));
        limited.push(...fees.filter((fee) => fee.capacity !== null && wanted.has(fee.id)));
        for (const fee of limited) {
          if ((await taken(fee)) + (wanted.get(fee.id) ?? 0) > (fee.capacity ?? 0)) {
            throw new ValidationError(
              `${fee.label} is full, so this registration cannot come back. Raise the limit first, or cancel someone else.`,
            );
          }
        }
        const ledger = await ledgerOf(db, row);
        // It was canceled after a payment for it completed: it comes back paid when that payment covers it, so the
        // payer is not asked to pay again. When it does not cover it, the organizer's list shows the payment received.
        const money = (await moneyBehind(db, [row.id])).get(row.id);
        // Canceled and then refunded: the person comes back owing the price again, so the returned payment leaves the
        // ledger. Left there, the registration stays "refunded", which owes nothing, through every later change.
        if (row.paymentStatus === "refunded") {
          adopted.push(...paymentReversals(ledger, "Restored after a refund", by));
          Object.assign(patch, { paidAt: null, paymentMethod: null, paymentRef: null });
        }
        if (row.paymentStatus === "unpaid" && money?.status === "completed") {
          // A payment that completed after the cancel is already on its ledger (settle writes it), so it is not added
          // twice; the status is then worked out from the ledger. An older row with no entry for it adopts it here.
          const credited = heldOfPayment(ledger, money.paymentId) !== null;
          if (credited || money.lineCents >= row.totalCents) {
            if (!credited) {
              adopted.push({
                kind: "payment",
                amountCents: -money.lineCents,
                method: PROVIDER_METHOD[money.provider],
                paymentId: money.paymentId,
                providerRef: money.captureId,
              });
            }
            Object.assign(patch, {
              paymentStatus: statusOf(summarize([...ledger, ...adopted]), row.totalCents),
              paymentMethod: PROVIDER_METHOD[money.provider],
              paymentRef: money.captureId,
              paidAt: money.completedAt ?? new Date(),
            });
          }
        }
      }
      await saveRegistration(
        db,
        row,
        patch,
        status === row.status ? adopted : [...adopted, statusEntry(status, by)],
        limited,
      );
      return status !== row.status;
    },

    /**
     * Checks a registration of this meeting in (or undoes it), and says whether that changed anything: one already in
     * keeps its arrival time. Only an active registration arrives: a canceled one is refused.
     */
    async checkIn(actor: Actor, editionId: string, registrationId: string, here: boolean) {
      const row = await mustManage(actor, registrationId);
      if (row.editionId !== editionId) throw new NotFoundError();
      if (here && row.status !== "active") {
        throw new ValidationError("This registration is canceled, so it cannot be checked in.");
      }
      const changed = await db
        .update(schema.registration)
        .set({ checkedInAt: here ? new Date() : null })
        .where(
          and(
            eq(schema.registration.id, registrationId),
            here ? isNull(schema.registration.checkedInAt) : undefined,
            // Still active: a cancellation that landed after the check above is not checked in.
            here ? eq(schema.registration.status, "active") : undefined,
          ),
        )
        .returning({ id: schema.registration.id });
      return changed.length > 0;
    },
  };
}
