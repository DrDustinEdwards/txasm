import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { isUniqueViolation } from "@dustinedwards/site-runtime/d1";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import * as schema from "../../db/schema";
import { ATTENDEE_LIMITS, EDITION_STATUSES } from "../vocab";
import {
  type Actor,
  AlreadyExistsError,
  clipText,
  type DB,
  DeadlinePassedError,
  FieldErrors,
  NotFoundError,
  runBatch,
  runsRegistrations,
  ValidationError,
} from "./core";
import { deadlinePassed } from "../format";
import { boughtLine } from "../registration-lines";
import { balanceCentsOf, paidCentsOf } from "../registration-money";
import { membershipWrites, personOnFile } from "./membership";
import { moneyBehind, pendingPayment } from "./payment-flags";
import {
  activeFees,
  type Category,
  cleanAttendee,
  feePrice,
  type Held,
  placesHeld,
  priceSelection,
  refuseOverLimit,
  refusedByBatch,
} from "./registration-pricing";
import { placesTaken, registrationWindow } from "./registrations";

type Registration = typeof schema.registration.$inferSelect;
type Item = typeof schema.registrationItem.$inferSelect;

/** The type and add-on quantities a registration is changed to. */
export interface ChangeInput {
  categoryId: string;
  /** Add-on id to how many. */
  addons?: Record<string, number>;
}

/** Another person in the registration's place. Their answers start empty; only the institution is kept, if retyped. */
export interface PersonInput {
  firstName: string;
  lastName: string;
  email: string;
  institution?: string | null;
}

/** What a change does to the money, worked out before anything is written, so the page can say it before it is confirmed. */
export interface ChangeQuote {
  fromText: string;
  toText: string;
  fromTotalCents: number;
  toTotalCents: number;
  currency: string;
  paidCents: number;
  /** Still to pay: all of it while unpaid, only the difference when a paid registration's total went up. */
  balanceCents: number;
  /** Paid money past the new total that is to be returned. */
  refundDueCents: number;
  /** Paid money past the new total that is not returned because the refund date has passed. */
  keptCents: number;
  noRefundAfter: Date | null;
}

const MESSAGES = {
  canceled: "A canceled registration cannot be changed.",
  refunded:
    "This registration was refunded. Ask an organizer to mark it not paid before it is changed.",
  taken:
    "A payment was taken for this registration that it does not show yet. An organizer has to check it first.",
  waiting:
    "A payment for this registration is still being confirmed. Try again in a few minutes, so nothing is charged twice.",
  nothing: "Nothing was changed.",
  moved: "This registration changed while you were making the change. Open it again and retry.",
  currency: "That type is priced in another currency, so an organizer has to make this change.",
};

/**
 * Changing a registration after it was made: a different type or add-ons, with only the difference in money moving, or
 * another person in its place. The registrant may while registration is open; an organizer of the meeting any time
 * before it is complete. Each change leaves a registration_change row. Refunds stay manual: a change that lowers a paid
 * total only flags what is owed back, and an organizer records it once it is returned.
 */
export function createRegistrationChanges(db: DB) {
  const taken = placesHeld(db);

  // The registration, its lines and its meeting, for someone allowed to change it now; who they are, so the record says.
  const load = async (actor: Actor, registrationId: string, now: number) => {
    const row = await db.query.registration.findFirst({
      where: eq(schema.registration.id, registrationId),
    });
    const organizer = row ? runsRegistrations(actor, row.editionId) : false;
    if (!row || (!organizer && row.registeredById !== actor.userId)) throw new NotFoundError();
    const edition = await db.query.edition.findFirst({
      where: eq(schema.edition.id, row.editionId),
    });
    if (!edition) throw new NotFoundError();
    if (row.status !== "active") throw new ValidationError(MESSAGES.canceled);
    if (organizer) {
      // Any time until the meeting is complete.
      if (EDITION_STATUSES.indexOf(edition.status) >= EDITION_STATUSES.indexOf("complete")) {
        throw new DeadlinePassedError("This meeting is complete, so its registrations are closed.");
      }
    } else if (registrationWindow(edition, now) !== "open") {
      throw new DeadlinePassedError(
        "Registration is not open, so ask an organizer to make this change.",
      );
    }
    const items = await db
      .select()
      .from(schema.registrationItem)
      .where(eq(schema.registrationItem.registrationId, row.id));
    return {
      row,
      items,
      edition,
      by: organizer ? ("organizer" as const) : ("registrant" as const),
    };
  };

  // What the registration holds, so what stays the same keeps its price.
  const heldOf = (row: Registration, items: Item[]): Held => {
    const addons = new Map(items.map((item) => [item.categoryId, item.amountCents]));
    const addonCents = items.reduce((sum, item) => sum + item.amountCents * item.quantity, 0);
    return { categoryId: row.categoryId, attendanceCents: row.totalCents - addonCents, addons };
  };

  // The meeting's fees a change may choose from: the active ones, and any the registration already holds.
  const feesFor = async (row: Registration, items: Item[]) => {
    const [active, all] = await Promise.all([
      activeFees(db, row.editionId),
      db
        .select()
        .from(schema.registrationCategory)
        .where(eq(schema.registrationCategory.editionId, row.editionId)),
    ]);
    const heldIds = new Set([row.categoryId, ...items.map((item) => item.categoryId)]);
    return [...active, ...all.filter((fee) => heldIds.has(fee.id) && !fee.active)];
  };

  // The change worked out: the new lines, the new total and what it does to the money. Nothing is written.
  const plan = async (row: Registration, items: Item[], input: ChangeInput, now: number) => {
    const fees = await feesFor(row, items);
    const priced = priceSelection(fees, input, now, heldOf(row, items));
    const { fee } = priced;
    if (!fee || priced.typeError || priced.addonError) {
      throw new FieldErrors([priced.typeError, priced.addonError].filter((e) => e !== null));
    }
    if (fee.currency !== row.currency) throw new ValidationError(MESSAGES.currency);
    const same =
      fee.id === row.categoryId &&
      priced.lines.length === items.length &&
      priced.lines.every((line) =>
        items.some(
          (item) => item.categoryId === line.categoryId && item.quantity === line.quantity,
        ),
      );
    if (same) throw new ValidationError(MESSAGES.nothing);

    const totalCents = priced.totalCents;
    const paid = paidCentsOf(row);
    const wasPaid = row.paymentStatus === "paid";
    // Paid money past the new total is owed back, unless the refund date had passed when it was changed: then it stays,
    // and counts toward a later increase. What an earlier change already flagged is never more than is still held.
    const credit = wasPaid ? Math.max(0, paid - totalCents) : 0;
    const refundsEnded = row.noRefundAfter !== null && deadlinePassed(row.noRefundAfter, now);
    const refundDueCents = refundsEnded ? Math.min(row.refundDueCents, credit) : credit;
    const next = {
      categoryId: fee.id,
      categoryLabel: fee.label,
      totalCents,
      paymentStatus: wasPaid
        ? ("paid" as const)
        : totalCents === 0
          ? ("waived" as const)
          : ("unpaid" as const),
      paidCents: wasPaid ? paid : null,
      refundDueCents,
    };
    const quote: ChangeQuote = {
      fromText: boughtLine({ categoryLabel: row.categoryLabel, items }),
      toText: boughtLine({ categoryLabel: fee.label, items: priced.lines }),
      fromTotalCents: row.totalCents,
      toTotalCents: totalCents,
      currency: row.currency,
      paidCents: wasPaid ? paid : 0,
      balanceCents: balanceCentsOf({ ...next, paidCents: next.paidCents }),
      refundDueCents,
      keptCents: credit - refundDueCents,
      noRefundAfter: row.noRefundAfter,
    };
    return { fees, priced, next, quote };
  };

  // The statements that write a change and its record in one batch; the last two refuse it, rolling the batch back, when
  // another write got to the row first or the new places are no longer there.
  const write = async (
    row: Registration,
    patch: Partial<typeof schema.registration.$inferInsert>,
    record: Omit<typeof schema.registrationChange.$inferInsert, "registrationId" | "editionId">,
    extra: {
      statements: Parameters<typeof runBatch>[1];
      limited?: Pick<Category, "id" | "kind">[];
    },
  ) => {
    const stamp = new Date();
    const next = { ...row, ...patch } as Registration;
    await runBatch(db, [
      db
        .update(schema.registration)
        .set({ ...patch, updatedAt: stamp })
        .where(
          and(
            eq(schema.registration.id, row.id),
            eq(schema.registration.status, "active"),
            eq(schema.registration.updatedAt, row.updatedAt),
          ),
        ),
      ...extra.statements,
      db.insert(schema.registrationChange).values({
        ...record,
        registrationId: row.id,
        editionId: row.editionId,
      }),
      ...(await membershipWrites(db, next)),
      // The update above did not run: something else wrote to the row since it was read.
      db
        .update(schema.registration)
        .set({ status: sql`NULL` })
        .where(
          and(
            eq(schema.registration.id, row.id),
            sql`${schema.registration.updatedAt} != ${stamp.getTime()}`,
          ),
        ),
      ...(extra.limited && extra.limited.length > 0
        ? [refuseOverLimit(db, row.id, extra.limited)]
        : []),
    ]);
  };

  // Money behind a registration that it does not show, or a payment still being confirmed, holds the change back.
  const guardMoney = async (row: Registration, now: number) => {
    if (row.paymentStatus === "refunded") throw new ValidationError(MESSAGES.refunded);
    const behind =
      row.paymentStatus === "unpaid"
        ? await moneyBehind(db, [row.id])
        : await moneyBehind(db, [row.id], ["mismatch"]);
    if (behind.has(row.id)) throw new ValidationError(MESSAGES.taken);
    if (await pendingPayment(db, [row.id], undefined, now)) {
      throw new ValidationError(MESSAGES.waiting);
    }
  };

  return {
    /**
     * What the change form offers: the registration, its lines and the fees it may move to, each priced as a change would
     * price it (what it already holds at the price it was bought at, the rest at today's) and marked full when no place is left.
     */
    async options(actor: Actor, registrationId: string, now = Date.now()) {
      const { row, items, edition, by } = await load(actor, registrationId, now);
      const [fees, counts] = await Promise.all([
        feesFor(row, items),
        placesTaken(db, row.editionId),
      ]);
      const held = heldOf(row, items);
      const lines = fees.map((fee) => {
        const own =
          fee.id === row.categoryId
            ? 1
            : (items.find((i) => i.categoryId === fee.id)?.quantity ?? 0);
        return {
          ...fee,
          priceCents: feePrice(fee, now, held),
          // Full for someone moving in; a type or add-on the registration already holds is never full for it.
          full: own === 0 && fee.capacity !== null && (counts.get(fee.id) ?? 0) >= fee.capacity,
        };
      });
      return {
        registration: { ...row, items },
        edition,
        by,
        fees: lines,
        balanceCents: balanceCentsOf(row),
        paidCents: paidCentsOf(row),
      };
    },

    /** What a change would do, said before it is made. Writes nothing. */
    async quote(actor: Actor, registrationId: string, input: ChangeInput, now = Date.now()) {
      const { row, items } = await load(actor, registrationId, now);
      await guardMoney(row, now);
      return (await plan(row, items, input, now)).quote;
    },

    /**
     * Changes the type and add-ons of an active registration, priced as registering is. A paid registration keeps what it
     * paid: a higher total leaves a balance due, a lower one flags the difference as owed back (unless the refund date
     * has passed). Unpaid, it is just priced again. Refused while a payment for it is unconfirmed.
     */
    async change(actor: Actor, registrationId: string, input: ChangeInput, now = Date.now()) {
      const { row, items, by } = await load(actor, registrationId, now);
      await guardMoney(row, now);
      const { fees, priced, next, quote } = await plan(row, items, input, now);
      // Places: only what the registration newly takes, so keeping a full type or add-on is never refused.
      const wanted = [
        ...(priced.fee && priced.fee.id !== row.categoryId
          ? [{ fee: priced.fee, quantity: 1 }]
          : []),
        ...priced.lines.flatMap((line) => {
          const fee = fees.find((f) => f.id === line.categoryId);
          const had = items.find((item) => item.categoryId === line.categoryId)?.quantity ?? 0;
          return fee && line.quantity > had ? [{ fee, quantity: line.quantity - had }] : [];
        }),
      ].filter((line) => line.fee.capacity !== null);
      for (const { fee, quantity } of wanted) {
        if ((await taken(fee)) + quantity > (fee.capacity ?? 0)) {
          throw new ValidationError(`${fee.label} is full.`);
        }
      }
      try {
        await write(
          row,
          next,
          {
            kind: "type",
            changedById: actor.userId,
            changedBy: by,
            fromText: quote.fromText,
            toText: quote.toText,
            fromTotalCents: quote.fromTotalCents,
            toTotalCents: quote.toTotalCents,
            paidCents: quote.paidCents,
            refundDueCents: quote.refundDueCents,
          },
          {
            statements: [
              db
                .delete(schema.registrationItem)
                .where(eq(schema.registrationItem.registrationId, row.id)),
              ...priced.lines.map((line) =>
                db.insert(schema.registrationItem).values({ registrationId: row.id, ...line }),
              ),
              // A checkout started for the old total can no longer be taken: it is closed, and a late capture is caught.
              db
                .update(schema.payment)
                .set({ status: "failed" })
                .where(
                  and(
                    inArray(schema.payment.status, ["created", "pending"]),
                    inArray(
                      schema.payment.id,
                      db
                        .select({ id: schema.paymentRegistration.paymentId })
                        .from(schema.paymentRegistration)
                        .where(eq(schema.paymentRegistration.registrationId, row.id)),
                    ),
                  ),
                ),
            ],
            limited: wanted.map((line) => line.fee),
          },
        );
      } catch (error) {
        if (!refusedByBatch(error)) throw error;
        const [again, ...counts] = await Promise.all([
          db.query.registration.findFirst({ where: eq(schema.registration.id, row.id) }),
          ...wanted.map((line) => taken(line.fee)),
        ]);
        const full = wanted.find((line, i) => counts[i] > (line.fee.capacity ?? 0));
        if (full && again?.updatedAt.getTime() === row.updatedAt.getTime()) {
          throw new ValidationError(`${full.fee.label} is full.`);
        }
        throw new ValidationError(MESSAGES.moved);
      }
      return quote;
    },

    /**
     * Puts another person in the registration's place: the name and email change, and what the first person answered
     * (badge name, diet, access, emergency contact, photo permission) is cleared, the institution kept only if retyped.
     * No money moves. Membership follows the new address as it does when someone registers.
     */
    async handOver(actor: Actor, registrationId: string, input: PersonInput, now = Date.now()) {
      const { row, by } = await load(actor, registrationId, now);
      const person = cleanAttendee(input);
      if (person.errors.length > 0) throw new FieldErrors(person.errors);
      if (row.checkedInAt) {
        throw new ValidationError(
          "This person is checked in. Undo the check-in before handing the registration over.",
        );
      }
      if (
        person.firstName === row.firstName &&
        person.lastName === row.lastName &&
        person.email === row.email
      ) {
        throw new ValidationError(MESSAGES.nothing);
      }
      const holder = await db.query.registration.findFirst({
        where: and(
          eq(schema.registration.editionId, row.editionId),
          eq(schema.registration.email, person.email),
        ),
      });
      if (holder && holder.id !== row.id) {
        // Does not say whose registration it is, so the form cannot be used to look addresses up.
        throw new AlreadyExistsError(
          holder.status === "active"
            ? "Someone is already registered with that email. Ask an organizer if you need to change it."
            : "A canceled registration already uses that email for this meeting. Ask an organizer for help.",
        );
      }
      const patch = {
        firstName: person.firstName as string,
        lastName: person.lastName as string,
        email: person.email,
        institution: clipText(input.institution, ATTENDEE_LIMITS.institution),
        badgeName: null,
        dietary: null,
        accessNeeds: null,
        emergencyContact: null,
        // The first person's permission is not the new person's: it starts off, and they set their own.
        photoOk: false,
        // The code on the first person's ticket stops working; a new one is made when the new person's is shown.
        checkInCode: null,
        personId: await personOnFile(db, row.registeredById, person.email),
      };
      const name = (r: Pick<Registration, "firstName" | "lastName" | "email">) =>
        `${r.firstName} ${r.lastName} (${r.email})`;
      try {
        await write(
          row,
          patch,
          {
            kind: "person",
            changedById: actor.userId,
            changedBy: by,
            fromText: name(row),
            toText: name(patch),
            fromTotalCents: row.totalCents,
            toTotalCents: row.totalCents,
            paidCents: paidCentsOf(row),
            refundDueCents: row.refundDueCents,
          },
          { statements: [] },
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AlreadyExistsError(
            "Someone is already registered with that email. Ask an organizer if you need to change it.",
          );
        }
        if (refusedByBatch(error)) throw new ValidationError(MESSAGES.moved);
        throw error;
      }
    },

    /**
     * An organizer records that the money a change left owed back was returned (in the provider's screens). The amount
     * leaves what the registration holds, and the flag clears.
     */
    async recordRefund(actor: Actor, registrationId: string) {
      const row = await db.query.registration.findFirst({
        where: eq(schema.registration.id, registrationId),
      });
      if (!row || !runsRegistrations(actor, row.editionId)) throw new NotFoundError();
      if (row.status !== "active" || row.refundDueCents === 0) {
        throw new ValidationError("No refund is owed for this registration.");
      }
      const paid = paidCentsOf(row);
      const left = Math.max(0, paid - row.refundDueCents);
      await write(
        row,
        { paidCents: left, refundDueCents: 0 },
        {
          kind: "refund",
          changedById: actor.userId,
          changedBy: "organizer",
          fromText: `Refund owed: ${formatMoney(row.refundDueCents, row.currency)}`,
          toText: `Refund returned: ${formatMoney(row.refundDueCents, row.currency)}`,
          fromTotalCents: row.totalCents,
          toTotalCents: row.totalCents,
          paidCents: left,
          refundDueCents: 0,
        },
        { statements: [] },
      ).catch((error: unknown) => {
        if (refusedByBatch(error)) throw new ValidationError(MESSAGES.moved);
        throw error;
      });
    },

    /** The changes made to a registration, oldest first: for the registrant who made it and the organizers of its meeting. */
    async history(actor: Actor, registrationId: string) {
      const row = await db.query.registration.findFirst({
        where: eq(schema.registration.id, registrationId),
      });
      if (
        !row ||
        (row.registeredById !== actor.userId && !runsRegistrations(actor, row.editionId))
      ) {
        throw new NotFoundError();
      }
      return db
        .select()
        .from(schema.registrationChange)
        .where(eq(schema.registrationChange.registrationId, registrationId))
        .orderBy(asc(schema.registrationChange.createdAt), desc(schema.registrationChange.id));
    },
  };
}
