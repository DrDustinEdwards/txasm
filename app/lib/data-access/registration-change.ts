import { and, eq, inArray, or } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { isUniqueViolation, runBatch } from "@dustinedwards/site-runtime/d1";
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
  runsRegistrations,
  ValidationError,
} from "./core";
import { deadlinePassed } from "../format";
import { boughtLine } from "../registration-lines";
import {
  dueCentsOf,
  REFUND_WAIVER_NOTE,
  statusOf,
  summarize,
  unreceivedOwedBackCents,
} from "../registration-money";
import { type EntryInput, entryWrites, guardedUpdate, ledgerOf } from "./registration-ledger";
import { membershipWrites, personOnFile } from "./membership";
import { provedAddressesOf } from "./people-find";
import { closeAttempts } from "./payment-flags";
import { guardMoney } from "./registration-adjust";
import {
  activeFees,
  type Category,
  cleanAttendee,
  feePrice,
  placesHeld,
  priceSelection,
  refuseOverLimit,
  refusedByBatch,
  noPlaces,
} from "./registration-pricing";
import { controls } from "./registration-attendee";
import {
  type ChangeInput,
  type ChangeQuote,
  heldOf,
  MESSAGES,
  refuseMovedPrice,
  type PersonInput,
  wantedUnits,
} from "./registration-change-types";
import { placesTaken, registrationWindow } from "./registrations";

type Registration = typeof schema.registration.$inferSelect;
type Item = typeof schema.registrationItem.$inferSelect;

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
    const mine = row ? await controls(db, actor, row) : false;
    if (!row || (!organizer && !mine)) throw new NotFoundError();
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
      // The actor controls it themself (whatever else they run).
      mine,
    };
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
    // A paid registration does not cross between a test meeting's pretend fee and its Real Payment fee.
    const held = fees.find((f) => f.id === row.categoryId);
    if (before.receivedCents > 0 && held && held.realPayment !== fee.realPayment) {
      throw new ValidationError(MESSAGES.realPayment);
    }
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
    const excess = unreceivedOwedBackCents(ledger, entries);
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
    const next = { ...row, ...patch } as Registration;
    await runBatch(db, [
      // Only if no one else wrote to the row since it was read (the second statement refuses the whole batch if so).
      ...guardedUpdate(db, row, patch),
      ...extra.statements,
      ...entryWrites(db, row, entries),
      ...(await membershipWrites(db, next)),
      ...(extra.limited && extra.limited.length > 0
        ? [refuseOverLimit(db, row.id, extra.limited)]
        : []),
    ]);
  };

  // Whether the person who registered it is the person it is for (their own address is the one on it).
  const registeredForSelf = async (row: Registration) => {
    const registrant = await db.query.user.findFirst({
      columns: { email: true },
      where: eq(schema.user.id, row.registeredById),
    });
    return registrant
      ? (await provedAddressesOf(db, registrant.email)).some(
          (address) => address.toLowerCase() === row.email.toLowerCase(),
        )
      : false;
  };

  return {
    /**
     * What the change form offers: the registration, its lines and the fees it may move to, each priced as a change would
     * price it (what it already holds at the price it was bought at, the rest at today's) and marked full when no place is left.
     */
    async options(actor: Actor, registrationId: string, now = Date.now()) {
      const { row, items, edition, by, mine } = await load(actor, registrationId, now);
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
        mine,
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
      await guardMoney(db, row);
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
      reviewedKeptCents?: number,
    ) {
      const { row, items, by } = await load(actor, registrationId, now);
      await guardMoney(db, row);
      const { fees, priced, next, quote, entries } = await plan(row, items, input, now);
      refuseMovedPrice(quote, reviewedTotalCents, reviewedKeptCents);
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
        const refusal = noPlaces(fee, await taken(fee), quantity);
        if (refusal) throw new ValidationError(refusal);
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
              closeAttempts(db, row.id),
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
        const refusal = wanted
          .map(({ fee, quantity }, i) => noPlaces(fee, counts[i], quantity))
          .find(Boolean);
        if (refusal && again?.revision === row.revision) throw new ValidationError(refusal);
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
      await guardMoney(db, row, true);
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
        // The badge printed for the first person is not theirs.
        badgePrintedAt: null,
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
          { statements: [closeAttempts(db, row.id)] },
        );
      } catch (error) {
        if (isUniqueViolation(error)) throw new AlreadyExistsError(MESSAGES.addressTaken);
        if (refusedByBatch(error)) throw new ValidationError(MESSAGES.moved);
        throw error;
      }
    },

    /**
     * The changes made to a registration, oldest first: for whoever controls it and the organizers of its meeting. Only
     * organizers get a change's reason, and only they and whoever handed it over get the names of a hand-over.
     */
    async history(actor: Actor, registrationId: string) {
      const row = await db.query.registration.findFirst({
        where: eq(schema.registration.id, registrationId),
      });
      const organizer = row ? runsRegistrations(actor, row.editionId) : false;
      if (!row || (!organizer && !(await controls(db, actor, row)))) throw new NotFoundError();
      const entry = schema.registrationEntry;
      const rows = await db
        .select({
          id: entry.id,
          kind: entry.kind,
          amountCents: entry.amountCents,
          fromText: entry.fromText,
          toText: entry.toText,
          fromTotalCents: entry.fromTotalCents,
          toTotalCents: entry.toTotalCents,
          note: entry.note,
          actorId: entry.actorId,
          actorRole: entry.actorRole,
          createdAt: entry.createdAt,
        })
        .from(entry)
        .where(
          and(
            eq(entry.registrationId, registrationId),
            or(
              inArray(entry.kind, ["adjustment", "transfer", "refund"]),
              // A refund recorded for money that was not owed back forgives the price by that much: shown with the rest.
              and(eq(entry.kind, "waiver"), eq(entry.note, REFUND_WAIVER_NOTE)),
            ),
          ),
        );
      // A payment reversed by hand takes its refund, and the price forgiven by it, back out of the ledger: money
      // bookkeeping, not a refund anyone made, so the history leaves both out.
      const undone = (e: (typeof rows)[number]) =>
        (e.kind === "refund" && e.amountCents < 0) || (e.kind === "waiver" && e.amountCents > 0);
      return rows
        .filter((e) => !undone(e))
        .map(({ actorId, ...e }) => ({
          ...e,
          note: organizer ? e.note : null,
          ...(e.kind === "transfer" && !organizer && actorId !== actor.userId
            ? { fromText: null, toText: null }
            : {}),
        }))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    },
  };
}
