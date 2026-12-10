import { asc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { DEFAULT_CURRENCY, REGISTRATION_KINDS, type RegistrationKind } from "../vocab";
import {
  type Actor,
  type DB,
  ForbiddenError,
  can,
  firstOrNotFound,
  runBatch,
  ValidationError,
} from "./core";
import { placesTaken } from "./registrations";
import { priceNow } from "./registration-pricing";

// The fee list of a meeting: registration types and add-ons, each with a price, an optional early price and a limit.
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

// The most one fee line may cost ($10,000) and the most places it may hold: well above any real meeting, low enough
// that a slipped zero or a pasted number is refused instead of stored and summed into a checkout.
const MAX_FEE_CENTS = 1_000_000;
const MAX_FEE_CAPACITY = 100_000;

export function assertCents(value: number, what: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new ValidationError(`${what} must be zero or more.`);
  }
  if (value > MAX_FEE_CENTS) {
    throw new ValidationError(`${what} must be $10,000 or less.`);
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
  if (earlyAmountCents !== null && earlyAmountCents >= input.amountCents) {
    throw new ValidationError("The early price has to be lower than the regular price.");
  }
  const capacity = input.capacity ?? null;
  if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1)) {
    throw new ValidationError("A limit must be a whole number of one or more.");
  }
  if (capacity !== null && capacity > MAX_FEE_CAPACITY) {
    throw new ValidationError("A limit must be 100,000 or fewer. Leave it empty for no limit.");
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
      if (!can(actor, "registrations")) throw new ForbiddenError();
      return byEdition(editionId);
    },

    /** The fees a person can pick from, each with what it costs today. */
    // The fees a person may pick now, each with its price today and whether its places are all taken (a full fee stays
    // listed, marked full, so nobody picks it and meets the error).
    async listOpen(editionId: string, now = Date.now()) {
      const [rows, taken] = await Promise.all([byEdition(editionId), placesTaken(db, editionId)]);
      return rows
        .filter((row) => row.active)
        .map((row) => ({
          ...row,
          priceCents: priceNow(row, now),
          full: row.capacity !== null && (taken.get(row.id) ?? 0) >= row.capacity,
        }));
    },

    async create(actor: Actor, editionId: string, input: FeeInput) {
      if (!can(actor, "registrations")) throw new ForbiddenError();
      const [created] = await db
        .insert(schema.registrationCategory)
        .values({ editionId, ...cleanFee(input) })
        .returning();
      return created;
    },

    async update(actor: Actor, id: string, input: FeeInput) {
      if (!can(actor, "registrations")) throw new ForbiddenError();
      return firstOrNotFound(
        db
          .update(schema.registrationCategory)
          .set(cleanFee(input))
          .where(eq(schema.registrationCategory.id, id))
          .returning(),
      );
    },

    /** Copies another meeting's fees into this one, so a new meeting starts from the last one's list. */
    async copyFrom(actor: Actor, editionId: string, fromEditionId: string) {
      if (!can(actor, "registrations")) throw new ForbiddenError();
      if (fromEditionId === editionId) {
        throw new ValidationError("Choose another meeting to copy the fees from.");
      }
      // A second copy would double every fee, so one is made only into a meeting that has none yet.
      if ((await byEdition(editionId)).length > 0) {
        throw new ValidationError(
          "This meeting already has fees. Copying would list each one twice; change them here instead.",
        );
      }
      const rows = await byEdition(fromEditionId);
      // The early price and its end date are left out on purpose: that date belongs to the meeting being copied from.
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
