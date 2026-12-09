import { and, asc, count, eq, sql } from "drizzle-orm";
import { isEmail } from "@dustinedwards/site-runtime/email";
import { inList } from "@dustinedwards/site-runtime/d1";
import { provesIdentity } from "./people-find";
import * as schema from "../../db/schema";
import { EDITION_STATUSES } from "../vocab";
import {
  type Actor,
  AlreadyExistsError,
  type DB,
  DeadlinePassedError,
  FieldErrors,
  isChair,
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
export function refundDeadline(
  fees: Pick<Category, "kind" | "earlyUntil" | "active">[],
): Date | null {
  const dates = fees
    .filter((fee) => fee.kind === "attendance" && fee.active && fee.earlyUntil)
    .map((fee) => (fee.earlyUntil as Date).getTime());
  return dates.length > 0 ? new Date(Math.max(...dates)) : null;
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

const text = (value: string | null | undefined, max = 200) =>
  (value ?? "").trim().slice(0, max) || null;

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

  // Whether a registration just written is past a fee's limit, by a fixed order (the time of its write, then its id)
  // that every writer computes alike: of two that went over the last place together, only the later one is over, so
  // both are never withdrawn and the place left free.
  const pastLimit = async (fee: Category, registrationId: string) => {
    const active = eq(schema.registration.status, "active");
    const rows =
      fee.kind === "attendance"
        ? await db
            .select({ id: schema.registration.id, quantity: sql<number>`1` })
            .from(schema.registration)
            .where(and(eq(schema.registration.categoryId, fee.id), active))
            .orderBy(asc(schema.registration.updatedAt), asc(schema.registration.id))
        : await db
            .select({ id: schema.registration.id, quantity: schema.registrationItem.quantity })
            .from(schema.registrationItem)
            .innerJoin(
              schema.registration,
              eq(schema.registration.id, schema.registrationItem.registrationId),
            )
            .where(and(eq(schema.registrationItem.categoryId, fee.id), active))
            .orderBy(asc(schema.registration.updatedAt), asc(schema.registration.id));
    let used = 0;
    for (const row of rows) {
      used += row.quantity;
      if (row.id === registrationId) return used > (fee.capacity ?? 0);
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

      const firstName = text(input.firstName, 80);
      const lastName = text(input.lastName, 80);
      const email = (text(input.email, 200) ?? "").toLowerCase();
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
          quantity > 20,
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
        errors.push({ id: `addon-${badAddon[0]}`, text: "Choose a quantity from 0 to 20." });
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
        if (existing.registeredById !== actor.userId && !isChair(actor, editionId)) {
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
        institution: text(input.institution),
        badgeName: text(input.badgeName, 60),
        dietary: text(input.dietary),
        accessNeeds: text(input.accessNeeds, 500),
        emergencyContact: text(input.emergencyContact),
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
      ]);
      // Two people can pass the check above at the same moment. Counted again now that the row is in, and the one
      // that went over the limit is withdrawn, so a limited fee is never oversold.
      for (const { fee: limited } of limitedFees) {
        if (!(await pastLimit(limited, id))) continue;
        const row = await db.query.registration.findFirst({
          where: eq(schema.registration.id, id),
        });
        if (row) await saveRegistration(db, row, { status: "canceled" });
        throw new ValidationError(`${limited.label} is full.`);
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
