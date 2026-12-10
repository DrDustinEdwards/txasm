import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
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
  ValidationError,
} from "./core";
import { deadlinePassed } from "../format";
import { membershipWrites } from "./membership";
import { moneyBehind, PROVIDER_METHOD } from "./payment-flags";
import { dueCentsOf, owedBackCentsOf, statusOf, summarize } from "../registration-money";
import {
  type EntryInput,
  entryWrites,
  guardedUpdate,
  ledgerOf,
  runGuarded,
  summariesForEdition,
} from "./registration-ledger";

type Registration = typeof schema.registration.$inferSelect;
type Category = typeof schema.registrationCategory.$inferSelect;

// A change to a registration and what it does to the person's membership, as one batch. With ledger entries, they are
// written with it, the cached balance follows, and the payment status is what the ledger then says (unless the change names one).
export async function saveRegistration(
  db: DB,
  row: Registration,
  changes: Partial<typeof schema.registration.$inferInsert>,
  entries: EntryInput[] = [],
) {
  // A cancellation keeps its time, which decides whether the fee is refunded; bringing it back clears it.
  let patch =
    changes.status && changes.status !== row.status && !("canceledAt" in changes)
      ? { ...changes, canceledAt: changes.status === "canceled" ? new Date() : null }
      : changes;
  if (entries.length > 0 && !patch.paymentStatus) {
    const ledger = summarize([...(await ledgerOf(db, row)), ...entries]);
    patch = { ...patch, paymentStatus: statusOf(ledger, patch.totalCents ?? row.totalCents) };
  }
  const next = { ...row, ...patch } as Registration;
  // Written only if no one else wrote to the registration since it was read (a refusal says so and saves nothing).
  await runGuarded(db, [
    ...guardedUpdate(db, row, patch),
    ...(entries.length > 0 ? entryWrites(db, row, entries) : []),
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

// For each registration, the part of its payments' refunds that no ledger holds: what the provider reports refunded on a
// payment (refunded_cents) less the refund entries written against it, shared out by the lines the payment took.
async function unassignedRefunds(db: DB, editionId: string): Promise<Map<string, number>> {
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
  const assigned = await db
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
      const money_ = await summariesForEdition(db, editionId, rows);
      // A refund the provider reports for part of a capture, which no registration's ledger holds yet: shown on the
      // registrations the payment covered until an organizer assigns it.
      const unassigned = await unassignedRefunds(db, editionId);
      // Dietary, access and emergency-contact details are for the people who run the meeting: an admin. A chair
      // plans the program and the badges, and does not need them.
      const withheld = isAdmin(actor)
        ? {}
        : { dietary: null, accessNeeds: null, emergencyContact: null };
      return (await withItems(rows)).map((row) => {
        const taken = behind.get(row.id);
        return {
          ...row,
          ...withheld,
          paidTwice: paidTwice.has(row.id),
          // What the ledger holds: money taken less refunds, and what is kept after the refund date.
          paidCents: money_.get(row.id)?.receivedCents ?? 0,
          keptCents: money_.get(row.id)?.keptCents ?? 0,
          // Still to pay: all of it while unpaid, the difference after a change made a paid registration dearer.
          balanceCents: row.status === "active" ? dueCentsOf(row) : 0,
          // Owed back: paid money past the total after a change or a check recorded twice; a canceled one's whole payment.
          refundOwedCents:
            row.status === "active"
              ? Math.min(owedBackCentsOf(row), money_.get(row.id)?.receivedCents ?? 0)
              : !pastRefundDeadline(row)
                ? (money_.get(row.id)?.receivedCents ?? 0)
                : 0,
          // A refund PayPal reports that is not assigned to a registration yet.
          refundNotAssignedCents: unassigned.get(row.id) ?? 0,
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
          return;
        }
      }
      // What is received now is what is still owed: the whole of it, or the balance left after a change. A registration
      // that owes nothing (paid already) only has its method and reference updated.
      const owed = dueCentsOf(row);
      const ref = clipText(input.ref, PAYMENT_REF_MAX);
      await saveRegistration(
        db,
        row,
        {
          paymentMethod: input.method,
          paymentRef: ref,
          paidAt: new Date(),
          ...(owed === 0 && row.paymentStatus !== "paid" ? { paymentStatus: "paid" as const } : {}),
        },
        owed > 0
          ? [
              {
                kind: "payment",
                amountCents: -owed,
                method: input.method,
                note: ref ? `Check or invoice number ${ref}` : null,
                actorId: actor.userId,
                actorRole: "organizer",
              },
            ]
          : [],
      );
    },

    /**
     * Marks a registration not paid (a payment recorded by mistake), refunded (the money was returned: the whole of what
     * is held) or no charge (what is owed is waived). Each writes its entry to the ledger. Money taken online is not
     * undone by hand: its payment record would stay completed.
     */
    async setPayment(
      actor: Actor,
      registrationId: string,
      paymentStatus: "unpaid" | "refunded" | "waived",
    ) {
      const row = await mustManage(actor, registrationId);
      const ledger = summarize(await ledgerOf(db, row));
      // Paid online, the refund is made in PayPal and then recorded by amount (recordRefund), or arrives by its webhook.
      if (row.paymentStatus === "paid") {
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
        if (ledger.paymentsCents > 0) {
          entries.push({
            kind: "payment",
            amountCents: ledger.paymentsCents,
            note: "Marked not paid",
            ...by,
          });
        }
        if (ledger.receivedCents < ledger.paymentsCents) {
          entries.push({
            kind: "refund",
            amountCents: -(ledger.paymentsCents - ledger.receivedCents),
            note: "Marked not paid",
            ...by,
          });
        }
        if (ledger.waivedCents > 0) {
          entries.push({
            kind: "waiver",
            amountCents: ledger.waivedCents,
            note: "Marked not paid",
            ...by,
          });
        }
      }
      await saveRegistration(
        db,
        row,
        {
          // Worked out from the ledger the entries leave, which is the requested status in every case that is allowed.
          paymentStatus: statusOf(
            summarize([...(await ledgerOf(db, row)), ...entries]),
            row.totalCents,
          ),
          // Marked not paid again: how and when it was paid goes with it, so no old check number is left on the row.
          ...(paymentStatus === "unpaid"
            ? { paidAt: null, paymentMethod: null, paymentRef: null }
            : {}),
        },
        entries,
      );
    },

    /**
     * Records a refund of an amount against a registration, once the treasurer has returned it in the provider's screens
     * (or by check). Partial refunds are what this is for: a student of five who canceled, a paid registration that
     * changed to a cheaper type. A refund PayPal reported for part of a payment and not yet assigned is taken up by it.
     */
    async recordRefund(actor: Actor, registrationId: string, amountCents: number) {
      const row = await mustManage(actor, registrationId);
      const ledger = summarize(await ledgerOf(db, row));
      if (!Number.isInteger(amountCents) || amountCents <= 0) {
        throw new ValidationError("Enter the amount refunded, more than zero.");
      }
      if (amountCents > ledger.receivedCents) {
        throw new ValidationError("That is more than this registration has paid.");
      }
      // The payment it was refunded against, when PayPal reported a refund for one that covers this registration and
      // nothing has taken up: the most recently completed, then by id, so the same record always names the same one.
      const [against] = await db
        .select({ id: schema.payment.id, provider: schema.payment.provider })
        .from(schema.paymentRegistration)
        .innerJoin(schema.payment, eq(schema.payment.id, schema.paymentRegistration.paymentId))
        .where(
          and(
            eq(schema.paymentRegistration.registrationId, row.id),
            eq(schema.payment.status, "completed"),
            gt(schema.payment.refundedCents, 0),
          ),
        )
        .orderBy(desc(schema.payment.completedAt), asc(schema.payment.id))
        .limit(1);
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
          method: against ? PROVIDER_METHOD[against.provider] : null,
          paymentId: against?.id ?? null,
          actorId: actor.userId,
          actorRole: "organizer",
        },
        ...(excess > 0 && stillHeld
          ? [
              {
                kind: "waiver" as const,
                amountCents: -excess,
                note: "Refunded without a change of price",
                actorId: actor.userId,
                actorRole: "organizer" as const,
              },
            ]
          : []),
      ]);
    },

    async setStatus(actor: Actor, registrationId: string, status: "active" | "canceled") {
      const row = await mustManage(actor, registrationId);
      const patch: Partial<typeof schema.registration.$inferInsert> = { status };
      const adopted: EntryInput[] = [];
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
        if (row.paymentStatus === "unpaid" && money?.status === "completed") {
          // A payment that completed after the cancel is already on its ledger (settle writes it), so it is not added
          // twice; the status is then worked out from the ledger. An older row with no entry for it adopts it here.
          const credited =
            row.balanceCents !== null &&
            (await ledgerOf(db, row)).length > 0 &&
            (
              await db
                .select({ id: schema.registrationEntry.id })
                .from(schema.registrationEntry)
                .where(
                  and(
                    eq(schema.registrationEntry.registrationId, row.id),
                    eq(schema.registrationEntry.kind, "payment"),
                    eq(schema.registrationEntry.providerRef, money.captureId ?? ""),
                  ),
                )
                .limit(1)
            ).length > 0;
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
              paymentStatus: statusOf(
                summarize([...(await ledgerOf(db, row)), ...adopted]),
                row.totalCents,
              ),
              paymentMethod: PROVIDER_METHOD[money.provider],
              paymentRef: money.captureId,
              paidAt: money.completedAt ?? new Date(),
            });
          }
        }
      }
      await saveRegistration(db, row, patch, adopted);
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
