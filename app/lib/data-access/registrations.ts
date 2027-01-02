import { and, asc, count, eq, sql } from "drizzle-orm";
import { inList, runBatch } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { ATTENDEE_LIMITS, EDITION_STATUSES } from "../vocab";
import { isAttendeeType } from "../fee-types";
import {
  type Actor,
  AlreadyExistsError,
  clipText,
  type DB,
  DeadlinePassedError,
  FieldErrors,
  ForbiddenError,
  runsRegistrations,
  NotFoundError,
  ValidationError,
} from "./core";
import { deadlinePassed } from "../format";
import { boughtLine } from "../registration-lines";
import type { FieldError } from "../field-errors";
import { membershipWrites, personOnFile } from "./membership";
import { closeAttempts, moneyBehind, pendingPayment } from "./payment-flags";
import { controls, controlsWhere } from "./registration-attendee";
import { createRegistrationAdmin } from "./registration-admin";
import { summarize } from "../registration-money";
import {
  CHANGED_MEANWHILE,
  type EntryInput,
  entryWrites,
  guardedUpdate,
  ledgerOf,
  paymentReversals,
} from "./registration-ledger";
import { saveRegistration, statusEntry } from "./registration-save";
import {
  activeFees,
  type Category,
  cleanAttendee,
  placesHeld,
  priceSelection,
  refuseOverLimit,
  refusedByBatch,
  noPlaces,
} from "./registration-pricing";
import { createSettings, type PlatformSettings } from "./settings";

type Edition = typeof schema.edition.$inferSelect;

export interface RegistrationInput {
  categoryId: string;
  firstName: string;
  lastName: string;
  email: string;
  institution?: string | null;
  badgeName?: string | null;
  dietary?: string | null;
  accessNeeds?: string | null;
  emergencyContact?: string | null;
  photoOk: boolean;
  /** Add-on id to how many. */
  addons?: Record<string, number>;
}

// Whether people may register for a meeting: from the "registration open" stage until the meeting is complete, inside
// the opens-at and closes-at times when they are set.
export function registrationWindow(
  ed: Pick<Edition, "status" | "registrationOpensAt" | "registrationClosesAt">,
  now = Date.now(),
): "notYet" | "open" | "closed" {
  const stage = EDITION_STATUSES.indexOf(ed.status);
  if (stage < EDITION_STATUSES.indexOf("registration_open")) return "notYet";
  if (stage >= EDITION_STATUSES.indexOf("complete")) return "closed";
  if (ed.registrationOpensAt && now < ed.registrationOpensAt.getTime()) return "notYet";
  if (ed.registrationClosesAt && deadlinePassed(ed.registrationClosesAt, now)) return "closed";
  return "open";
}

/**
 * The last day a registration fee is refunded: the branch keeps fees after the early registration deadline (the
 * treasurer's rule, 2026). With fees on different early dates, the latest one; null when no fee has an early price.
 */
function refundDeadline(
  fees: (Pick<Category, "kind" | "earlyUntil" | "active"> & { sponsor?: boolean })[],
): Date | null {
  const dates = fees
    .filter((fee) => isAttendeeType(fee) && fee.active && fee.earlyUntil)
    .map((fee) => (fee.earlyUntil as Date).getTime());
  return dates.length > 0 ? new Date(Math.max(...dates)) : null;
}

/**
 * How many places each of a meeting's fees has taken by active registrations, in two grouped reads whatever the number
 * of fees: an attendance fee counts its registrations, an add-on the quantities ordered.
 */
export async function placesTaken(db: DB, editionId: string): Promise<Map<string, number>> {
  const active = and(
    eq(schema.registration.editionId, editionId),
    eq(schema.registration.status, "active"),
  );
  const [attendance, addons] = await Promise.all([
    db
      .select({ id: schema.registration.categoryId, n: count() })
      .from(schema.registration)
      .where(active)
      .groupBy(schema.registration.categoryId),
    db
      .select({
        id: schema.registrationItem.categoryId,
        n: sql<number>`coalesce(sum(${schema.registrationItem.quantity}), 0)`,
      })
      .from(schema.registrationItem)
      .innerJoin(
        schema.registration,
        eq(schema.registration.id, schema.registrationItem.registrationId),
      )
      .where(active)
      .groupBy(schema.registrationItem.categoryId),
  ]);
  return new Map([...attendance, ...addons].map((row) => [row.id, Number(row.n)]));
}

/**
 * The date after which a meeting's registration fees are not refunded: its early deadline (refundDeadline) while the
 * branch's refund rule in Settings is on, else none. The form, the invoice and the registration mail all say it.
 */
export function refundsEndAt(
  settings: Pick<PlatformSettings, "refundsEndAtEarlyDeadline">,
  fees: (Pick<Category, "kind" | "earlyUntil" | "active"> & { sponsor?: boolean })[],
): Date | null {
  return settings.refundsEndAtEarlyDeadline ? refundDeadline(fees) : null;
}

export function createRegistrations(db: DB) {
  const editionOf = async (editionId: string) => {
    const ed = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
    if (!ed) throw new NotFoundError("meeting not found");
    return ed;
  };

  const taken = placesHeld(db);

  return {
    /**
     * Registers one attendee. The price is worked out here, never taken from the form. At the desk (an organizer adding
     * a walk-in) the registration window does not apply, and the registration belongs to the person it names, not to the
     * organizer's own account: it is theirs to see, pay and cancel, and never in the organizer's own list or payment.
     */
    async register(
      actor: Actor,
      editionId: string,
      input: RegistrationInput,
      now = Date.now(),
      { atDesk = false } = {},
    ) {
      if (atDesk && !runsRegistrations(actor, editionId)) throw new ForbiddenError();
      const ed = await editionOf(editionId);
      const window = atDesk ? "open" : registrationWindow(ed, now);
      if (window === "notYet") throw new ValidationError("Registration is not open yet.");
      if (window === "closed") throw new DeadlinePassedError("Registration has closed.");

      const fees = await activeFees(db, editionId);
      const priced = priceSelection(fees, input, now);
      const { fee } = priced;
      const attendee = cleanAttendee(input);
      const { firstName, lastName, email } = attendee;

      // Every field in error at once, each with the id of its field on the form.
      const errors: FieldError[] = [
        ...(priced.typeError ? [priced.typeError] : []),
        ...attendee.errors,
        ...(priced.addonError ? [priced.addonError] : []),
      ];
      const noRefundAfter = refundsEndAt(await createSettings(db).get(), fees);
      if (errors.length > 0 || !fee || !firstName || !lastName) throw new FieldErrors(errors);

      const existing = await db.query.registration.findFirst({
        where: and(
          eq(schema.registration.editionId, editionId),
          eq(schema.registration.email, email),
        ),
      });
      if (existing && existing.status === "active") {
        // Does not say whose registration it is, so the form cannot be used to look addresses up.
        throw new AlreadyExistsError(
          "Someone is already registered with that email. Ask an organizer if you need to change it.",
        );
      }
      if (existing) {
        // A canceled row is only taken over by the person who made it or a chair, and never while money is held for it
        // (a payment that completed after the cancel counts too): a retake would be asked to pay again.
        if (
          existing.paymentStatus === "paid" ||
          (await moneyBehind(db, [existing.id])).has(existing.id)
        ) {
          throw new AlreadyExistsError(
            "That registration was paid and then canceled. Ask an organizer to help.",
          );
        }
        // Whoever controls it (the maker, or the person it was handed to) or a chair; once handed over the one who made
        // it no longer does, so cannot overwrite it.
        if (!runsRegistrations(actor, editionId) && !(await controls(db, actor, existing))) {
          throw new AlreadyExistsError(
            "Someone is already registered with that email. Ask an organizer if you need to change it.",
          );
        }
        // A payment tried for it whose answer is not known may still land: the retake waits, so it is not paid twice.
        if (await pendingPayment(db, [existing.id])) {
          throw new AlreadyExistsError(
            "A payment for that registration is still being confirmed. Try again in a few minutes.",
          );
        }
      }

      const chosen = [
        { fee, quantity: 1 },
        ...priced.lines.flatMap((line) => {
          const addon = fees.find((f) => f.id === line.categoryId);
          return addon ? [{ fee: addon, quantity: line.quantity }] : [];
        }),
      ];
      const limitedFees = chosen.filter((line) => line.fee.capacity !== null);
      for (const { fee: limited, quantity } of limitedFees) {
        const refusal = noPlaces(limited, await taken(limited), quantity);
        if (refusal) throw new ValidationError(refusal);
      }

      // The typed address picks a person record only when it is the registering account's own address, which that
      // account proved by signing in. Someone registering another person types an address they have not proved.
      const personId = await personOnFile(db, actor.userId, email);

      const lines = priced.lines;
      const { totalCents } = priced;
      const id = existing?.id ?? crypto.randomUUID();
      const values = {
        editionId,
        registeredById: actor.userId,
        // A row taken over is the taker's, not held by the person it names; one added at the desk is theirs.
        heldByAttendee: atDesk,
        personId,
        categoryId: fee.id,
        categoryLabel: fee.label,
        firstName,
        lastName,
        email,
        institution: clipText(input.institution, ATTENDEE_LIMITS.institution),
        badgeName: clipText(input.badgeName, ATTENDEE_LIMITS.badgeName),
        dietary: clipText(input.dietary, ATTENDEE_LIMITS.dietary),
        accessNeeds: clipText(input.accessNeeds, ATTENDEE_LIMITS.accessNeeds),
        emergencyContact: clipText(input.emergencyContact, ATTENDEE_LIMITS.emergencyContact),
        photoOk: input.photoOk,
        noRefundAfter,
        status: "active" as const,
        totalCents,
        currency: fee.currency,
        // Nothing to pay is settled at once; anything else waits for a payment.
        paymentStatus: totalCents === 0 ? ("waived" as const) : ("unpaid" as const),
        paymentMethod: null,
        paymentRef: null,
        paidAt: null,
        // A taken-over row starts again: nothing of the earlier registration carries over.
        checkedInAt: null,
        checkInCode: null,
        badgePrintedAt: null,
        canceledAt: null,
        accountDeletedAt: null,
      };
      // Membership starts the day of registration; a taken-over row keeps its first date.
      const registeredAt = existing?.createdAt ?? new Date(now);
      const by = {
        actorId: actor.userId,
        actorRole: runsRegistrations(actor, editionId)
          ? ("organizer" as const)
          : ("registrant" as const),
      };
      const bought = {
        toText: boughtLine({ categoryLabel: fee.label, items: lines }),
        toTotalCents: totalCents,
        ...by,
      };
      // A taken-over row that was ever paid keeps that on its ledger: what is left of it is taken back out, and the price
      // moves to the new one. Any other starts its ledger again, with the charge.
      const before = existing ? await ledgerOf(db, existing) : [];
      const paidBefore = existing && before.some((entry) => entry.kind === "payment");
      const reversed = paidBefore ? paymentReversals(before, "Registered again", by) : [];
      const owed = summarize([...before, ...reversed]).balanceCents;
      const entries: EntryInput[] = paidBefore
        ? [
            ...reversed,
            {
              kind: "adjustment",
              amountCents: totalCents - owed,
              fromText: existing.categoryLabel,
              fromTotalCents: existing.totalCents,
              ...bought,
            },
          ]
        : [{ kind: "charge", amountCents: totalCents, ...bought }];
      const created = { id, ...values, createdAt: registeredAt };
      try {
        await runBatch(db, [
          // A canceled registration for the same address is taken over, so the address stays unique per meeting.
          // A checkout opened for the row before it was canceled was for the old price and person: it is closed.
          ...(existing
            ? [...guardedUpdate(db, existing, values), closeAttempts(db, existing.id)]
            : [db.insert(schema.registration).values(created)]),
          ...(paidBefore
            ? entryWrites(db, existing, entries)
            : [
                db
                  .delete(schema.registrationEntry)
                  .where(eq(schema.registrationEntry.registrationId, id)),
                ...entryWrites(db, { ...created, balanceCents: 0 }, entries),
              ]),
          db.delete(schema.registrationItem).where(eq(schema.registrationItem.registrationId, id)),
          ...lines.map((line) =>
            db.insert(schema.registrationItem).values({ registrationId: id, ...line }),
          ),
          ...(await membershipWrites(db, created)),
          // Two people can pass the check above at the same moment: the batch counts again with its own row in.
          // Every fee chosen, not only those limited when read: a limit set since is held too.
          refuseOverLimit(
            db,
            id,
            chosen.map((line) => line.fee),
          ),
        ]);
      } catch (error) {
        if (!refusedByBatch(error)) throw error;
        const counts = await Promise.all(limitedFees.map((line) => taken(line.fee)));
        const refusal = limitedFees
          .map((line, i) => noPlaces(line.fee, counts[i], line.quantity))
          .find(Boolean);
        throw new ValidationError(refusal ?? CHANGED_MEANWHILE);
      }
      return { id, totalCents };
    },

    /** How many active registrations hold a fee or add-on. */
    taken,

    /** Every registration the signed-in account controls, oldest first, with only what its page shows. */
    async listMine(actor: Actor, editionId?: string) {
      const rows = await db
        .select({
          id: schema.registration.id,
          editionId: schema.registration.editionId,
          firstName: schema.registration.firstName,
          lastName: schema.registration.lastName,
          email: schema.registration.email,
          categoryLabel: schema.registration.categoryLabel,
          status: schema.registration.status,
          totalCents: schema.registration.totalCents,
          currency: schema.registration.currency,
          paymentStatus: schema.registration.paymentStatus,
          balanceCents: schema.registration.balanceCents,
          noRefundAfter: schema.registration.noRefundAfter,
        })
        .from(schema.registration)
        .where(
          editionId
            ? and(await controlsWhere(db, actor), eq(schema.registration.editionId, editionId))
            : await controlsWhere(db, actor),
        )
        .orderBy(asc(schema.registration.createdAt));
      const items = rows.length
        ? await db
            .select()
            .from(schema.registrationItem)
            .where(
              inList(
                schema.registrationItem.registrationId,
                rows.map((r) => r.id),
              ),
            )
        : [];
      return rows.map((row) => ({
        ...row,
        items: items.filter((item) => item.registrationId === row.id),
      }));
    },

    /** The person who made a registration cancels it while registration is open. Paid ones go to an organizer. */
    async cancelMine(actor: Actor, registrationId: string, now = Date.now()) {
      const row = await db.query.registration.findFirst({
        where: eq(schema.registration.id, registrationId),
      });
      if (!row || !(await controls(db, actor, row))) throw new NotFoundError();
      // A second press writes no second line.
      if (row.status === "canceled") return;
      if (row.paymentStatus === "paid") {
        throw new ValidationError("This registration is paid. Ask an organizer to cancel it.");
      }
      // Registration has to be open: before it opens or after it closes, an organizer cancels.
      if (registrationWindow(await editionOf(row.editionId), now) !== "open") {
        throw new ValidationError("Registration is not open, so ask an organizer to cancel this.");
      }
      // Money a payment took for it that the row does not show (taken after a cancel, or for another amount) waits for
      // an organizer too. A checkout still open does not: it is closed unpaid when the payer returns (payments.ts).
      if ((await moneyBehind(db, [row.id])).has(row.id)) {
        throw new ValidationError("A payment was taken for this registration. Ask an organizer.");
      }
      await saveRegistration(db, row, { status: "canceled" }, [
        statusEntry("canceled", { actorId: actor.userId, actorRole: "registrant" }),
      ]);
    },

    ...createRegistrationAdmin(db, taken),
  };
}
