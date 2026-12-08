import { and, asc, count, eq, inArray } from "drizzle-orm";
import * as schema from "../../db/schema";
import {
  DEFAULT_CURRENCY,
  EDITION_STATUSES,
  PAYMENT_METHODS,
  type PaymentMethod,
  REGISTRATION_KINDS,
  type RegistrationKind,
} from "../vocab";
import {
  type Actor,
  AlreadyExistsError,
  type DB,
  DeadlinePassedError,
  ForbiddenError,
  isAdmin,
  isChair,
  NotFoundError,
  runBatch,
  ValidationError,
} from "./core";
import { membershipWrites } from "./membership";

type Edition = typeof schema.edition.$inferSelect;
type Category = typeof schema.registrationCategory.$inferSelect;

export interface FeeInput {
  kind: RegistrationKind;
  label: string;
  description?: string | null;
  amountCents: number;
  earlyAmountCents?: number | null;
  earlyUntil?: Date | null;
  capacity?: number | null;
  currency?: string;
  sortOrder?: number;
  active?: boolean;
}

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
  if (ed.registrationClosesAt && now > ed.registrationClosesAt.getTime()) return "closed";
  return "open";
}

/** What a fee costs now: the early price until its date, the full price after. */
export function priceNow(
  fee: Pick<Category, "amountCents" | "earlyAmountCents" | "earlyUntil">,
  now = Date.now(),
): number {
  const early = fee.earlyAmountCents !== null && fee.earlyUntil && now <= fee.earlyUntil.getTime();
  return early ? (fee.earlyAmountCents as number) : fee.amountCents;
}

function assertCents(value: number, what: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new ValidationError(`${what} must be zero or more.`);
  }
}

function cleanFee(input: FeeInput) {
  const label = input.label.trim();
  if (!label) throw new ValidationError("Name is required.");
  if (!REGISTRATION_KINDS.includes(input.kind)) throw new ValidationError("Choose a kind.");
  assertCents(input.amountCents, "The price");
  const earlyAmountCents = input.earlyAmountCents ?? null;
  const earlyUntil = input.earlyUntil ?? null;
  if ((earlyAmountCents === null) !== (earlyUntil === null)) {
    throw new ValidationError("An early price needs both the price and the date it ends.");
  }
  if (earlyAmountCents !== null) assertCents(earlyAmountCents, "The early price");
  const capacity = input.capacity ?? null;
  if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1)) {
    throw new ValidationError("A limit must be a whole number of one or more.");
  }
  return {
    kind: input.kind,
    label,
    description: input.description?.trim() || null,
    amountCents: input.amountCents,
    earlyAmountCents,
    earlyUntil,
    capacity,
    currency: input.currency?.trim().toLowerCase() || DEFAULT_CURRENCY,
    sortOrder: input.sortOrder ?? 0,
    active: input.active ?? true,
  };
}

const text = (value: string | null | undefined, max = 200) =>
  (value ?? "").trim().slice(0, max) || null;

export function createRegistrationCategories(db: DB) {
  const byEdition = (editionId: string) =>
    db
      .select()
      .from(schema.registrationCategory)
      .where(eq(schema.registrationCategory.editionId, editionId))
      .orderBy(
        asc(schema.registrationCategory.kind),
        asc(schema.registrationCategory.sortOrder),
        asc(schema.registrationCategory.label),
      );

  return {
    async listForEdition(actor: Actor, editionId: string) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      return byEdition(editionId);
    },

    /** The fees a person can pick from, each with what it costs today. */
    async listOpen(editionId: string, now = Date.now()) {
      const rows = (await byEdition(editionId)).filter((row) => row.active);
      return rows.map((row) => ({ ...row, priceCents: priceNow(row, now) }));
    },

    async create(actor: Actor, editionId: string, input: FeeInput) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const [created] = await db
        .insert(schema.registrationCategory)
        .values({ editionId, ...cleanFee(input) })
        .returning();
      return created;
    },

    async update(actor: Actor, id: string, input: FeeInput) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const [row] = await db
        .update(schema.registrationCategory)
        .set(cleanFee(input))
        .where(eq(schema.registrationCategory.id, id))
        .returning();
      if (!row) throw new NotFoundError();
      return row;
    },

    /** Copies another meeting's fees into this one, so a new meeting starts from the last one's list. */
    async copyFrom(actor: Actor, editionId: string, fromEditionId: string) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const rows = await byEdition(fromEditionId);
      await runBatch(
        db,
        rows.map((row) =>
          db.insert(schema.registrationCategory).values({
            editionId,
            kind: row.kind,
            label: row.label,
            description: row.description,
            amountCents: row.amountCents,
            capacity: row.capacity,
            currency: row.currency,
            sortOrder: row.sortOrder,
            active: row.active,
          }),
        ),
      );
      return { copied: rows.length };
    },
  };
}

export function createRegistrations(db: DB) {
  const editionOf = async (editionId: string) => {
    const ed = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
    if (!ed) throw new NotFoundError("meeting not found");
    return ed;
  };

  const withItems = async (rows: (typeof schema.registration.$inferSelect)[]) => {
    if (rows.length === 0) return [];
    const items = await db
      .select()
      .from(schema.registrationItem)
      .innerJoin(
        schema.registration,
        eq(schema.registration.id, schema.registrationItem.registrationId),
      )
      .where(eq(schema.registration.editionId, rows[0].editionId));
    return rows.map((row) => ({
      ...row,
      items: items
        .filter((item) => item.registration_item.registrationId === row.id)
        .map((item) => item.registration_item),
    }));
  };

  const mustManage = async (actor: Actor, registrationId: string) => {
    const row = await db.query.registration.findFirst({
      where: eq(schema.registration.id, registrationId),
    });
    if (!row) throw new NotFoundError();
    if (!isChair(actor, row.editionId)) throw new ForbiddenError();
    return row;
  };

  // A change to a registration and what it does to the person's membership, as one batch.
  const save = async (
    row: typeof schema.registration.$inferSelect,
    patch: Partial<typeof schema.registration.$inferInsert>,
  ) => {
    const next = { ...row, ...patch } as typeof row;
    await runBatch(db, [
      db.update(schema.registration).set(patch).where(eq(schema.registration.id, row.id)),
      ...(await membershipWrites(db, next)),
    ]);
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
      if (!firstName || !lastName) throw new ValidationError("Enter a first and last name.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new ValidationError("Enter a valid email address.");
      }
      if (!input.conductAgreed) {
        throw new ValidationError("Agree to the meeting code of conduct to register.");
      }

      const fees = (
        await db
          .select()
          .from(schema.registrationCategory)
          .where(eq(schema.registrationCategory.editionId, editionId))
      ).filter((fee) => fee.active);
      const fee = fees.find((f) => f.id === input.categoryId && f.kind === "attendance");
      if (!fee) throw new ValidationError("Choose a registration type.");

      const wanted = Object.entries(input.addons ?? {}).filter(([, quantity]) => quantity > 0);
      const addons = wanted.map(([id, quantity]) => {
        const addon = fees.find((f) => f.id === id && f.kind === "addon");
        if (!addon || !Number.isInteger(quantity) || quantity > 20) {
          throw new ValidationError("Check the add-ons.");
        }
        return { addon, quantity };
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
        if (existing.paymentStatus === "paid") {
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
        if ((await this.taken(limited)) + quantity > (limited.capacity ?? 0)) {
          throw new ValidationError(`${limited.label} is full.`);
        }
      }

      const [match] = await db
        .select({ personId: schema.personEmail.personId })
        .from(schema.personEmail)
        .where(eq(schema.personEmail.email, email));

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
        conductAgreedAt: new Date(now),
        status: "active" as const,
        totalCents,
        currency: fee.currency,
        // Nothing to pay is settled at once; anything else waits for a payment.
        paymentStatus: totalCents === 0 ? ("waived" as const) : ("unpaid" as const),
        // A taken-over row was never paid (refused above), so there is no payment record to keep.
        paymentMethod: null,
        paymentRef: null,
        paidAt: null,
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
        if ((await this.taken(limited)) <= (limited.capacity ?? 0)) continue;
        const row = await db.query.registration.findFirst({
          where: eq(schema.registration.id, id),
        });
        if (row) await save(row, { status: "canceled" });
        throw new ValidationError(`${limited.label} is full.`);
      }
      return { id, totalCents };
    },

    /** How many active registrations hold a fee or add-on. */
    async taken(fee: Pick<Category, "id" | "kind">) {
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
    },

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
            .where(inArray(schema.edition.id, [...new Set(rows.map((r) => r.editionId))]))
        : [];
      const items: (typeof schema.registrationItem.$inferSelect)[] = [];
      // D1 takes 100 bound values a statement.
      for (let i = 0; i < rows.length; i += 80) {
        const ids = rows.slice(i, i + 80).map((r) => r.id);
        items.push(
          ...(await db
            .select()
            .from(schema.registrationItem)
            .where(inArray(schema.registrationItem.registrationId, ids))),
        );
      }
      return rows.map((row) => ({
        ...row,
        edition: editions.find((e) => e.id === row.editionId) ?? null,
        items: items.filter((item) => item.registrationId === row.id),
      }));
    },

    /** The person who made a registration cancels it while registration is open. Paid ones go to an organizer. */
    async cancelMine(actor: Actor, registrationId: string) {
      const row = await db.query.registration.findFirst({
        where: eq(schema.registration.id, registrationId),
      });
      if (!row || row.registeredById !== actor.userId) throw new NotFoundError();
      if (row.paymentStatus === "paid") {
        throw new ValidationError("This registration is paid. Ask an organizer to cancel it.");
      }
      await save(row, { status: "canceled" });
    },

    async listForEdition(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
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
      return (await withItems(rows)).map((row) => ({
        ...row,
        // Paid and then canceled, or canceled before a payment finished: either way money is owed back.
        refundDue:
          row.status === "canceled" && (row.paymentStatus === "paid" || orphaned.has(row.id)),
      }));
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
      await save(row, {
        paymentStatus: "paid",
        paymentMethod: input.method,
        paymentRef: text(input.ref),
        paidAt: new Date(),
      });
    },

    async setPayment(
      actor: Actor,
      registrationId: string,
      paymentStatus: "unpaid" | "refunded" | "waived",
    ) {
      const row = await mustManage(actor, registrationId);
      await save(row, { paymentStatus, ...(paymentStatus === "unpaid" ? { paidAt: null } : {}) });
    },

    async setStatus(actor: Actor, registrationId: string, status: "active" | "canceled") {
      await save(await mustManage(actor, registrationId), { status });
    },

    async checkIn(actor: Actor, registrationId: string, here: boolean) {
      await mustManage(actor, registrationId);
      await db
        .update(schema.registration)
        .set({ checkedInAt: here ? new Date() : null })
        .where(eq(schema.registration.id, registrationId));
    },

    async setNote(actor: Actor, registrationId: string, note: string) {
      await mustManage(actor, registrationId);
      await db
        .update(schema.registration)
        .set({ adminNote: text(note, 1000) })
        .where(eq(schema.registration.id, registrationId));
    },
  };
}
