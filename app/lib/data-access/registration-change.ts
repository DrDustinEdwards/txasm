import { and, eq, inArray, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { isUniqueViolation } from "@dustinedwards/site-runtime/d1";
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
import { dueCentsOf, statusOf, summarize } from "../registration-money";
import { type EntryInput, entryWrites, ledgerOf } from "./registration-ledger";
import { membershipWrites, personOnFile } from "./membership";
import { provedAddressesOf } from "./people-find";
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
import { controls } from "./registration-attendee";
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

/** The price moved between the review and the confirmation; the new quote is to be shown again. */
export class PriceMovedError extends ValidationError {
  constructor(readonly quote: ChangeQuote) {
    super("The price changed since you reviewed it. Check the new price, then confirm again.");
  }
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
  // The same words whether the address is on an active registration, a canceled one, or taken in the meantime.
  addressTaken:
    "That email cannot be used for this registration. Ask an organizer if you need help.",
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
    if (!row || (!organizer && !(await controls(db, actor, row)))) throw new NotFoundError();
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

  // Units by fee: a fee bought at two prices is two lines.
  const wantedUnits = (lines: Array<{ categoryId: string; quantity: number }>) => {
    const by = new Map<string, number>();
    for (const line of lines)
      by.set(line.categoryId, (by.get(line.categoryId) ?? 0) + line.quantity);
    return by;
  };

  // What the registration holds, so what stays the same keeps its price.
  const heldOf = (row: Registration, items: Item[]): Held => {
    const addons = new Map<string, Array<{ quantity: number; amountCents: number }>>();
    for (const item of items) {
      addons.set(item.categoryId, [
        ...(addons.get(item.categoryId) ?? []),
        { quantity: item.quantity, amountCents: item.amountCents },
      ]);
    }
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
    const [was, now_] = [wantedUnits(items), wantedUnits(priced.lines)];
    const same =
      fee.id === row.categoryId &&
      was.size === now_.size &&
      [...now_].every(([id, quantity]) => was.get(id) === quantity);
    if (same) throw new ValidationError(MESSAGES.nothing);

    const totalCents = priced.totalCents;
    const ledger = await ledgerOf(db, row);
    const before = summarize(ledger);
    // The difference moves the balance, and nothing else does: paid money stays paid, so a dearer registration owes
    // the difference and a cheaper one is owed it back. After the refund date the difference is kept instead, not
    // returned and not owed.
    const diff = totalCents - row.totalCents;
    const refundsEnded = row.noRefundAfter !== null && deadlinePassed(row.noRefundAfter, now);
    const keptCents =
      refundsEnded && diff < 0 ? Math.min(-diff, Math.max(0, -(before.balanceCents + diff))) : 0;
    const entries: EntryInput[] = [
      {
        kind: "adjustment",
        amountCents: diff,
        fromText: boughtLine({ categoryLabel: row.categoryLabel, items }),
        toText: boughtLine({ categoryLabel: fee.label, items: priced.lines }),
        fromTotalCents: row.totalCents,
        toTotalCents: totalCents,
      },
      ...(keptCents > 0
        ? [
            {
              kind: "kept" as const,
              amountCents: keptCents,
              note: "Not refunded after the refund date",
            },
          ]
        : []),
    ];
    // Owed back is only ever money actually received: a waived registration made cheaper has its waiver come down with the
    // price, so no one is told they are owed what they never paid.
    const excess = -summarize([...ledger, ...entries]).balanceCents - before.receivedCents;
    if (excess > 0) {
      entries.push({
        kind: "waiver",
        amountCents: excess,
        note: "A waived fee comes down with the price",
      });
    }
    const after = summarize([...ledger, ...entries]);
    const next = {
      categoryId: fee.id,
      categoryLabel: fee.label,
      totalCents,
      paymentStatus: statusOf(after, totalCents),
    };
    const quote: ChangeQuote = {
      fromText: entries[0].fromText as string,
      toText: entries[0].toText as string,
      fromTotalCents: row.totalCents,
      toTotalCents: totalCents,
      currency: row.currency,
      paidCents: after.receivedCents,
      balanceCents: Math.max(0, after.balanceCents),
      refundDueCents: Math.min(Math.max(0, -after.balanceCents), after.receivedCents),
      keptCents,
      noRefundAfter: row.noRefundAfter,
    };
    return { fees, priced, next, quote, entries };
  };

  // The statements that write a change and its ledger entries in one batch; the second refuses it, rolling the batch back,
  // when another write got to the row first, and the last when the new places are no longer there.
  const write = async (
    row: Registration,
    patch: Partial<typeof schema.registration.$inferInsert>,
    entries: EntryInput[],
    extra: { statements: BatchItem<"sqlite">[]; limited?: Pick<Category, "id" | "kind">[] },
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
      // Straight after it, before any other write bumps the row's time: the update did not run, because something else
      // wrote to the row since it was read.
      db
        .update(schema.registration)
        .set({ status: sql`NULL` })
        .where(
          and(
            eq(schema.registration.id, row.id),
            sql`${schema.registration.updatedAt} != ${stamp.getTime()}`,
          ),
        ),
      ...extra.statements,
      ...entryWrites(db, row, entries),
      ...(await membershipWrites(db, next)),
      ...(extra.limited && extra.limited.length > 0
        ? [refuseOverLimit(db, row.id, extra.limited)]
        : []),
    ]);
  };

  // A checkout started for the old total or the old person can no longer be taken: it is closed, and a late capture is caught.
  const closeAttempts = (registrationId: string) =>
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
              .where(eq(schema.paymentRegistration.registrationId, registrationId)),
          ),
        ),
      );

  // Whether the person who registered it is the person it is for (their own address is the one on it).
  const registeredForSelf = async (row: Registration) => {
    const registrant = await db.query.user.findFirst({
      columns: { email: true },
      where: eq(schema.user.id, row.registeredById),
    });
    return registrant ? (await provedAddressesOf(db, registrant.email)).includes(row.email) : false;
  };

  // Money behind a registration that it does not show, or a payment still being confirmed, holds the change back.
  const guardMoney = async (row: Registration, refundedOk = false) => {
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
      // Only what the form shows: never the organizer's note, the person on file, the check-in code or the dietary,
      // access and emergency-contact answers, whoever asks.
      const units = [...wantedUnits(items)].map(([categoryId, quantity]) => ({
        categoryId,
        quantity,
      }));
      return {
        registration: {
          id: row.id,
          editionId: row.editionId,
          firstName: row.firstName,
          lastName: row.lastName,
          email: row.email,
          institution: row.institution,
          categoryId: row.categoryId,
          categoryLabel: row.categoryLabel,
          currency: row.currency,
          totalCents: row.totalCents,
          items: units,
        },
        edition: { id: edition.id, name: edition.name, slug: edition.slug },
        by,
        fees: lines.map((fee) => ({
          id: fee.id,
          kind: fee.kind,
          label: fee.label,
          description: fee.description,
          currency: fee.currency,
          priceCents: fee.priceCents,
          full: fee.full,
        })),
        balanceCents: dueCentsOf(row),
        // Handing it over passes control to the new person (they change, cancel and pay it); otherwise the one who
        // registered it keeps it.
        controlPasses: row.heldByAttendee || (await registeredForSelf(row)),
      };
    },

    /** What a change would do, said before it is made. Writes nothing. */
    async quote(actor: Actor, registrationId: string, input: ChangeInput, now = Date.now()) {
      const { row, items } = await load(actor, registrationId, now);
      await guardMoney(row);
      return (await plan(row, items, input, now)).quote;
    },

    /**
     * Changes the type and add-ons of an active registration, priced as registering is. A paid registration keeps what it
     * paid: a higher total leaves a balance due, a lower one flags the difference as owed back (unless the refund date
     * has passed). Unpaid, it is just priced again. Refused while a payment for it is unconfirmed.
     */
    async change(
      actor: Actor,
      registrationId: string,
      input: ChangeInput,
      now = Date.now(),
      reviewedTotalCents?: number,
    ) {
      const { row, items, by } = await load(actor, registrationId, now);
      await guardMoney(row);
      const { fees, priced, next, quote, entries } = await plan(row, items, input, now);
      // The person confirms the price they were shown: when it has moved since (an early price ended, a fee changed), the
      // fresh quote goes back to them and nothing is written.
      if (reviewedTotalCents !== undefined && reviewedTotalCents !== quote.toTotalCents) {
        throw new PriceMovedError(quote);
      }
      // Places: only what the registration newly takes, so keeping a full type or add-on is never refused.
      const wanted = [
        ...(priced.fee && priced.fee.id !== row.categoryId
          ? [{ fee: priced.fee, quantity: 1 }]
          : []),
        ...[...wantedUnits(priced.lines)].flatMap(([id, quantity]) => {
          const fee = fees.find((f) => f.id === id);
          const had = wantedUnits(items).get(id) ?? 0;
          return fee && quantity > had ? [{ fee, quantity: quantity - had }] : [];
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
          entries.map((entry) => ({ ...entry, actorId: actor.userId, actorRole: by })),
          {
            statements: [
              db
                .delete(schema.registrationItem)
                .where(eq(schema.registrationItem.registrationId, row.id)),
              ...priced.lines.map((line) =>
                db.insert(schema.registrationItem).values({ registrationId: row.id, ...line }),
              ),
              closeAttempts(row.id),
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
      await guardMoney(row, true);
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
      if (holder && holder.id !== row.id) throw new AlreadyExistsError(MESSAGES.addressTaken);
      // Whoever registered themself hands control to the person it goes to; a group's organizer who registered someone
      // else keeps it. Decided on the address as it was, before it changes.
      const registeredThemself = await registeredForSelf(row);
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
        // The organizers' note was about the first person, and so is a pending removal of their account's records.
        adminNote: null,
        accountDeletedAt: null,
        heldByAttendee: row.heldByAttendee || registeredThemself,
        personId: await personOnFile(db, row.registeredById, person.email),
      };
      const name = (r: Pick<Registration, "firstName" | "lastName" | "email">) =>
        `${r.firstName} ${r.lastName} (${r.email})`;
      try {
        await write(
          row,
          patch,
          [
            {
              kind: "transfer",
              amountCents: 0,
              fromText: name(row),
              toText: name(patch),
              fromTotalCents: row.totalCents,
              toTotalCents: row.totalCents,
              actorId: actor.userId,
              actorRole: by,
            },
          ],
          { statements: [closeAttempts(row.id)] },
        );
      } catch (error) {
        if (isUniqueViolation(error)) throw new AlreadyExistsError(MESSAGES.addressTaken);
        if (refusedByBatch(error)) throw new ValidationError(MESSAGES.moved);
        throw error;
      }
    },

    /** The changes made to a registration, oldest first: for the registrant who made it and the organizers of its meeting. */
    async history(actor: Actor, registrationId: string) {
      const row = await db.query.registration.findFirst({
        where: eq(schema.registration.id, registrationId),
      });
      if (!row || (!runsRegistrations(actor, row.editionId) && !(await controls(db, actor, row)))) {
        throw new NotFoundError();
      }
      const rows = await db
        .select()
        .from(schema.registrationEntry)
        .where(
          and(
            eq(schema.registrationEntry.registrationId, registrationId),
            inArray(schema.registrationEntry.kind, ["adjustment", "transfer", "refund"]),
          ),
        );
      return rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    },
  };
}
