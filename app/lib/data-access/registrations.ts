import { and, asc, count, eq, or, sql } from "drizzle-orm";
import { isEmail } from "@dustinedwards/site-runtime/email";
import { inList } from "@dustinedwards/site-runtime/d1";
import { provesIdentity } from "./people-find";
import * as schema from "../../db/schema";
import { ATTENDEE_LIMITS, EDITION_STATUSES, MAX_ADDON_QUANTITY } from "../vocab";
import {
  type Actor,
  AlreadyExistsError,
  clipText,
  type DB,
  DeadlinePassedError,
  FieldErrors,
  runsRegistrations,
  NotFoundError,
  runBatch,
  ValidationError,
} from "./core";
import { deadlinePassed } from "../format";
import type { FieldError } from "../field-errors";
import { membershipWrites, registrantOwnsEmail } from "./membership";
import { moneyBehind } from "./payment-flags";
import { createRegistrationAdmin, saveRegistration } from "./registration-admin";
import { createSettings, type PlatformSettings } from "./settings";

type Edition = typeof schema.edition.$inferSelect;
type Category = typeof schema.registrationCategory.$inferSelect;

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
  conductAgreed: boolean;
  /** Agreed that fees are not refunded after the meeting's refund deadline (asked only when it has one). */
  refundPolicyAgreed: boolean;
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

/** What a fee costs now: the early price until its date, the full price after. */
export function priceNow(
  fee: Pick<Category, "amountCents" | "earlyAmountCents" | "earlyUntil">,
  now = Date.now(),
): number {
  const early =
    fee.earlyAmountCents !== null && fee.earlyUntil && !deadlinePassed(fee.earlyUntil, now);
  return early ? (fee.earlyAmountCents as number) : fee.amountCents;
}

/**
 * The last day a registration fee is refunded: the branch keeps fees after the early registration deadline (the
 * treasurer's rule, 2026). With fees on different early dates, the latest one; null when no fee has an early price.
 */
function refundDeadline(fees: Pick<Category, "kind" | "earlyUntil" | "active">[]): Date | null {
  const dates = fees
    .filter((fee) => fee.kind === "attendance" && fee.active && fee.earlyUntil)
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
 * branch's refund rule in Settings is on, else none, and then no refund agreement is asked.
 */
export function refundsEndAt(
  settings: Pick<PlatformSettings, "refundsEndAtEarlyDeadline">,
  fees: Pick<Category, "kind" | "earlyUntil" | "active">[],
): Date | null {
  return settings.refundsEndAtEarlyDeadline ? refundDeadline(fees) : null;
}

export function createRegistrations(db: DB) {
  const editionOf = async (editionId: string) => {
    const ed = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
    if (!ed) throw new NotFoundError("meeting not found");
    return ed;
  };

  // How many active registrations hold a fee or add-on.
  const taken = async (fee: Pick<Category, "id" | "kind">) => {
    const active = eq(schema.registration.status, "active");
    if (fee.kind === "attendance") {
      const [row] = await db
        .select({ n: count() })
        .from(schema.registration)
        .where(and(eq(schema.registration.categoryId, fee.id), active));
      return row?.n ?? 0;
    }
    const rows = await db
      .select({ quantity: schema.registrationItem.quantity })
      .from(schema.registrationItem)
      .innerJoin(
        schema.registration,
        eq(schema.registration.id, schema.registrationItem.registrationId),
      )
      .where(and(eq(schema.registrationItem.categoryId, fee.id), active));
    return rows.reduce((sum, row) => sum + row.quantity, 0);
  };

  // How many places of a fee the active registrations hold, as SQL, so the count is taken inside the batch that writes.
  const placesUsed = (fee: Pick<Category, "id" | "kind">) =>
    fee.kind === "attendance"
      ? sql`(SELECT count(*) FROM registration r WHERE r.category_id = ${fee.id} AND r.status = 'active')`
      : sql`(SELECT coalesce(sum(i.quantity), 0) FROM registration_item i JOIN registration r ON r.id = i.registration_id WHERE i.category_id = ${fee.id} AND r.status = 'active')`;

  // The last statement of a registration's batch: when the batch's own write took any limited fee past its capacity,
  // it sets the row's status to null, which the NOT NULL column refuses, so D1 rolls the whole batch back (a batch is
  // one transaction, run with no other write between its statements). The count and the write are one atomic step,
  // so two people taking the last place at the same moment never both get it, and the one refused leaves nothing.
  // The capacity is read as stored, so a limit an organizer changed a moment ago is the one held.
  const refuseOverLimit = (registrationId: string, limited: Pick<Category, "id" | "kind">[]) =>
    db
      .update(schema.registration)
      .set({ status: sql`NULL` })
      .where(
        and(
          eq(schema.registration.id, registrationId),
          or(
            ...limited.map(
              (fee) =>
                sql`${placesUsed(fee)} > (SELECT c.capacity FROM registration_category c WHERE c.id = ${fee.id})`,
            ),
          ),
        ),
      );
  const isOverLimit = (error: unknown) => {
    for (let e = error, hops = 0; e && hops < 4; hops += 1) {
      if (e instanceof Error && /NOT NULL constraint failed: registration\.status/i.test(e.message))
        return true;
      e = (e as { cause?: unknown }).cause;
    }
    return false;
  };

  return {
    /** Registers one attendee. The price is worked out here, never taken from the form. */
    async register(actor: Actor, editionId: string, input: RegistrationInput, now = Date.now()) {
      const ed = await editionOf(editionId);
      const window = registrationWindow(ed, now);
      if (window === "notYet") throw new ValidationError("Registration is not open yet.");
      if (window === "closed") throw new DeadlinePassedError("Registration has closed.");

      const firstName = clipText(input.firstName, ATTENDEE_LIMITS.firstName);
      const lastName = clipText(input.lastName, ATTENDEE_LIMITS.lastName);
      const email = (clipText(input.email, ATTENDEE_LIMITS.email) ?? "").toLowerCase();
      const fees = (
        await db
          .select()
          .from(schema.registrationCategory)
          .where(eq(schema.registrationCategory.editionId, editionId))
      ).filter((fee) => fee.active);
      const fee = fees.find((f) => f.id === input.categoryId && f.kind === "attendance");
      const wanted = Object.entries(input.addons ?? {}).filter(([, quantity]) => quantity > 0);
      const badAddon = wanted.find(
        ([id, quantity]) =>
          !fees.some((f) => f.id === id && f.kind === "addon") ||
          !Number.isInteger(quantity) ||
          quantity > MAX_ADDON_QUANTITY,
      );

      // Every field in error at once, each with the id of its field on the form.
      const errors: FieldError[] = [];
      if (!fee) errors.push({ id: "categoryId", text: "Choose a registration type." });
      if (!firstName) errors.push({ id: "firstName", text: "Enter a first name." });
      if (!lastName) errors.push({ id: "lastName", text: "Enter a last name." });
      if (!isEmail(email)) {
        errors.push({ id: "email", text: "Enter a valid email address." });
      }
      if (badAddon) {
        errors.push({
          id: `addon-${badAddon[0]}`,
          text: `Choose a quantity from 0 to ${MAX_ADDON_QUANTITY}.`,
        });
      }
      // The agreements are the ones Settings names: no code of conduct text, no conduct agreement asked.
      const policy = await createSettings(db).get();
      const conductAsked = policy.conductText !== "";
      if (conductAsked && !input.conductAgreed) {
        errors.push({
          id: "conductAgreed",
          text: "Agree to the meeting code of conduct to register.",
        });
      }
      const noRefundAfter = refundsEndAt(policy, fees);
      if (noRefundAfter && !input.refundPolicyAgreed) {
        errors.push({
          id: "refundPolicyAgreed",
          text: "Agree to the refund policy to register.",
        });
      }
      if (errors.length > 0 || !fee || !firstName || !lastName) throw new FieldErrors(errors);

      const addons = wanted.flatMap(([id, quantity]) => {
        const addon = fees.find((f) => f.id === id && f.kind === "addon");
        return addon ? [{ addon, quantity }] : [];
      });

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
        // A canceled row is only taken over by the person who made it or a chair, and never once it was paid:
        // the payment record stays as it is.
        // A payment that completed after the cancel counts too: its money is behind the row, so a retake would be
        // asked to pay again.
        if (
          existing.paymentStatus === "paid" ||
          (await moneyBehind(db, [existing.id])).has(existing.id)
        ) {
          throw new AlreadyExistsError(
            "That registration was paid and then canceled. Ask an organizer to help.",
          );
        }
        if (existing.registeredById !== actor.userId && !runsRegistrations(actor, editionId)) {
          throw new AlreadyExistsError(
            "Someone is already registered with that email. Ask an organizer if you need to change it.",
          );
        }
      }

      const limitedFees = [
        { fee, quantity: 1 },
        ...addons.map((a) => ({ fee: a.addon, quantity: a.quantity })),
      ].filter((line) => line.fee.capacity !== null);
      for (const { fee: limited, quantity } of limitedFees) {
        if ((await taken(limited)) + quantity > (limited.capacity ?? 0)) {
          throw new ValidationError(`${limited.label} is full.`);
        }
      }

      // The typed address picks a person record only when it is the registering account's own address, which that
      // account proved by signing in. Someone registering another person types an address they have not proved.
      const [match] = (await registrantOwnsEmail(db, actor.userId, email))
        ? await db
            .select({ personId: schema.personEmail.personId })
            .from(schema.personEmail)
            .where(and(eq(schema.personEmail.email, email), provesIdentity))
        : [];

      const lines = addons.map(({ addon, quantity }) => ({
        categoryId: addon.id,
        label: addon.label,
        quantity,
        amountCents: priceNow(addon, now),
      }));
      const totalCents =
        priceNow(fee, now) + lines.reduce((sum, line) => sum + line.amountCents * line.quantity, 0);
      const id = existing?.id ?? crypto.randomUUID();
      const values = {
        editionId,
        registeredById: actor.userId,
        personId: match?.personId ?? null,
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
        conductAgreedAt: conductAsked ? new Date(now) : null,
        noRefundAfter,
        refundPolicyAgreedAt: noRefundAfter ? new Date(now) : null,
        status: "active" as const,
        totalCents,
        currency: fee.currency,
        // Nothing to pay is settled at once; anything else waits for a payment.
        paymentStatus: totalCents === 0 ? ("waived" as const) : ("unpaid" as const),
        // A taken-over row was never paid (refused above), so there is no payment record to keep.
        paymentMethod: null,
        paymentRef: null,
        paidAt: null,
        // A taken-over row starts again: nothing of the earlier registration carries over.
        checkedInAt: null,
        canceledAt: null,
        adminNote: null,
      };
      // Membership starts the day of registration; a taken-over row keeps its first date.
      const registeredAt = existing?.createdAt ?? new Date(now);
      try {
        await runBatch(db, [
          // A canceled registration for the same address is taken over, so the address stays unique per meeting.
          existing
            ? db.update(schema.registration).set(values).where(eq(schema.registration.id, id))
            : db.insert(schema.registration).values({ id, ...values, createdAt: registeredAt }),
          db.delete(schema.registrationItem).where(eq(schema.registrationItem.registrationId, id)),
          ...lines.map((line) =>
            db.insert(schema.registrationItem).values({ registrationId: id, ...line }),
          ),
          ...(await membershipWrites(db, { id, ...values, createdAt: registeredAt })),
          // Two people can pass the check above at the same moment: the batch counts again with its own row in.
          ...(limitedFees.length > 0
            ? [
                refuseOverLimit(
                  id,
                  limitedFees.map((line) => line.fee),
                ),
              ]
            : []),
        ]);
      } catch (error) {
        if (!isOverLimit(error)) throw error;
        const counts = await Promise.all(limitedFees.map((line) => taken(line.fee)));
        const full =
          limitedFees.find((line, i) => counts[i] + line.quantity > (line.fee.capacity ?? 0)) ??
          limitedFees[0];
        throw new ValidationError(`${full.fee.label} is full.`);
      }
      return { id, totalCents };
    },

    /** How many active registrations hold a fee or add-on. */
    taken,

    /** Every registration the signed-in account made, for itself or for others, newest first. */
    async listMine(actor: Actor, editionId?: string) {
      const rows = await db
        .select()
        .from(schema.registration)
        .where(
          editionId
            ? and(
                eq(schema.registration.registeredById, actor.userId),
                eq(schema.registration.editionId, editionId),
              )
            : eq(schema.registration.registeredById, actor.userId),
        )
        .orderBy(asc(schema.registration.createdAt));
      const editions = rows.length
        ? await db
            .select({ id: schema.edition.id, name: schema.edition.name, slug: schema.edition.slug })
            .from(schema.edition)
            .where(inList(schema.edition.id, [...new Set(rows.map((r) => r.editionId))]))
        : [];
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
        edition: editions.find((e) => e.id === row.editionId) ?? null,
        items: items.filter((item) => item.registrationId === row.id),
      }));
    },

    /** The person who made a registration cancels it while registration is open. Paid ones go to an organizer. */
    async cancelMine(actor: Actor, registrationId: string, now = Date.now()) {
      const row = await db.query.registration.findFirst({
        where: eq(schema.registration.id, registrationId),
      });
      if (!row || row.registeredById !== actor.userId) throw new NotFoundError();
      if (row.paymentStatus === "paid") {
        throw new ValidationError("This registration is paid. Ask an organizer to cancel it.");
      }
      // Registration has to be open: before it opens or after it closes, an organizer cancels.
      if (registrationWindow(await editionOf(row.editionId), now) !== "open") {
        throw new ValidationError("Registration is not open, so ask an organizer to cancel this.");
      }
      // A payment started for it and not yet answered may still take the money: that waits for an organizer too.
      if ((await moneyBehind(db, [row.id])).has(row.id)) {
        throw new ValidationError("A payment was taken for this registration. Ask an organizer.");
      }
      await saveRegistration(db, row, { status: "canceled" });
    },

    ...createRegistrationAdmin(db, taken),
  };
}
