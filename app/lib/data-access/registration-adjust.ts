import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { ADJUST_NOTE_MAX, EDITION_STATUSES } from "../vocab";
import { boughtLine } from "../registration-lines";
import { statusOf, summarize, unreceivedOwedBackCents } from "../registration-money";
import {
  type Actor,
  clipText,
  type DB,
  DeadlinePassedError,
  NotFoundError,
  runsRegistrations,
  ValidationError,
} from "./core";
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { membershipWrites } from "./membership";
import { closeAttempts, moneyBehind, pendingPayment } from "./payment-flags";
import { assertCents } from "./registration-fees";
import { type EntryInput, entryWrites, guardedUpdate, ledgerOf } from "./registration-ledger";
import { MESSAGES } from "./registration-change-types";
import { refusedByBatch } from "./registration-pricing";

type Registration = typeof schema.registration.$inferSelect;

/**
 * Money behind a registration that it does not show, or a payment still being confirmed, holds a change of its money
 * back. A refunded registration is changed only where `refundedOk` (a hand-over moves no money).
 */
export async function guardMoney(db: DB, row: Registration, refundedOk = false) {
  if (row.paymentStatus === "refunded" && !refundedOk) {
    throw new ValidationError(MESSAGES.refunded);
  }
  const behind =
    row.paymentStatus === "unpaid"
      ? await moneyBehind(db, [row.id])
      : await moneyBehind(db, [row.id], ["mismatch"]);
  if (behind.has(row.id)) throw new ValidationError(MESSAGES.taken);
  if (await pendingPayment(db, [row.id])) {
    throw new ValidationError(MESSAGES.waiting);
  }
}

/**
 * An organizer's correction of what a registration costs, for a total that is wrong for a reason the type and add-ons do
 * not say (a fee agreed by hand, a mistake). It is a change like any other: an adjustment entry in the ledger with the
 * difference, the old and new total and the organizer's note, written with the new total in one guarded batch, so the
 * balance, the payment status and the history all follow. Paid money stays paid: a dearer total owes the difference, a
 * cheaper one is owed back. Open checkouts for the old total are closed.
 */
export function createRegistrationAdjust(db: DB) {
  return {
    async adjustTotal(
      actor: Actor,
      registrationId: string,
      input: { totalCents: number; note: string | null | undefined },
    ) {
      const row = await db.query.registration.findFirst({
        where: eq(schema.registration.id, registrationId),
      });
      if (!row) throw new NotFoundError();
      // Like the change pages: anyone but an organizer of the meeting is told there is no such registration.
      if (!runsRegistrations(actor, row.editionId)) throw new NotFoundError();
      const edition = await db.query.edition.findFirst({
        where: eq(schema.edition.id, row.editionId),
      });
      if (!edition) throw new NotFoundError();
      if (row.status !== "active") throw new ValidationError(MESSAGES.canceled);
      if (EDITION_STATUSES.indexOf(edition.status) >= EDITION_STATUSES.indexOf("complete")) {
        throw new DeadlinePassedError("This meeting is complete, so its registrations are closed.");
      }
      assertCents(input.totalCents, "The total");
      const note = clipText(input.note, ADJUST_NOTE_MAX);
      if (!note) throw new ValidationError("Say why the total changes: it is kept in the history.");
      const items = await db
        .select()
        .from(schema.registrationItem)
        .where(eq(schema.registrationItem.registrationId, row.id));
      // The add-ons keep their prices; the type's own price takes the rest, so the total can never be below them.
      const addonCents = items.reduce((sum, item) => sum + item.amountCents * item.quantity, 0);
      if (input.totalCents < addonCents) {
        throw new ValidationError("The total cannot be less than the add-ons it holds.");
      }
      const diff = input.totalCents - row.totalCents;
      if (diff === 0) throw new ValidationError(MESSAGES.nothing);
      await guardMoney(db, row);
      const ledger = await ledgerOf(db, row);
      const line = boughtLine({ categoryLabel: row.categoryLabel, items });
      const entries: EntryInput[] = [
        {
          kind: "adjustment",
          amountCents: diff,
          fromText: line,
          toText: line,
          fromTotalCents: row.totalCents,
          toTotalCents: input.totalCents,
          note,
          actorId: actor.userId,
          actorRole: "organizer",
        },
      ];
      const excess = unreceivedOwedBackCents(ledger, entries);
      if (excess > 0) {
        entries.push({
          kind: "waiver",
          amountCents: excess,
          note: "A waived fee comes down with the price",
          actorId: actor.userId,
          actorRole: "organizer",
        });
      }
      const patch = {
        totalCents: input.totalCents,
        paymentStatus: statusOf(summarize([...ledger, ...entries]), input.totalCents),
      };
      try {
        await runBatch(db, [
          // Refuses the whole batch if anyone wrote to the registration since it was read here.
          ...guardedUpdate(db, row, patch),
          closeAttempts(db, row.id),
          ...entryWrites(db, row, entries),
          ...(await membershipWrites(db, { ...row, ...patch })),
        ]);
      } catch (error) {
        if (refusedByBatch(error)) throw new ValidationError(MESSAGES.moved);
        throw error;
      }
    },
  };
}
