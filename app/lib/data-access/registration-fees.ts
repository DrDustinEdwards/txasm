import { and, asc, eq, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { DEFAULT_CURRENCY } from "../vocab";
import { FEE_TYPES, type FeeType } from "../fee-types";
import {
  type Actor,
  type DB,
  ForbiddenError,
  can,
  firstOrNotFound,
  isAdmin,
  NotFoundError,
  ValidationError,
} from "./core";
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { placesTaken } from "./registrations";
import { priceNow } from "./registration-pricing";
import { isTestMeeting } from "./real-only";

const ALREADY_HAS_FEES =
  "This meeting already has fees. Copying would list each one twice; change them here instead.";

// The fee list of a meeting: registration types and add-ons, each with a price, an optional early price and a limit.
export interface FeeInput {
  kind: FeeType;
  label: string;
  description?: string | null;
  amountCents: number;
  earlyAmountCents?: number | null;
  earlyUntil?: Date | null;
  capacity?: number | null;
  currency?: string;
  sortOrder?: number;
  active?: boolean;
  /** Paid through the live provider, so real money moves. Admins only, and only in a test meeting; left out keeps what it was. */
  realPayment?: boolean;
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
  if (!FEE_TYPES.includes(input.kind)) throw new ValidationError("Choose a kind.");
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
    kind: input.kind === "sponsor" ? ("attendance" as const) : input.kind,
    sponsor: input.kind === "sponsor",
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

// A fee marked Real Payment takes real money inside a test meeting, so only an admin sets it and only in a test meeting
// (the database refuses it anywhere else too). An admin alone also changes one that is marked, since its price is money.
async function assertMayBeReal(db: DB, actor: Actor, editionId: string) {
  if (!isAdmin(actor)) throw new ForbiddenError();
  if (!(await isTestMeeting(db, editionId))) {
    throw new ValidationError("Only a fee of a test meeting can be a Real Payment.");
  }
}

export function createRegistrationCategories(db: DB) {
  const byEdition = (editionId: string) =>
    db
      .select()
      .from(schema.registrationCategory)
      .where(eq(schema.registrationCategory.editionId, editionId))
      .orderBy(
        asc(schema.registrationCategory.kind),
        // Sponsor levels follow the attendee types wherever the fees are listed.
        asc(schema.registrationCategory.sponsor),
        asc(schema.registrationCategory.sortOrder),
        asc(schema.registrationCategory.label),
      );

  return {
    async listForEdition(actor: Actor, editionId: string) {
      if (!can(actor, "registrations", editionId)) throw new ForbiddenError();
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
      if (!can(actor, "registrations", editionId)) throw new ForbiddenError();
      if (input.realPayment) await assertMayBeReal(db, actor, editionId);
      const [created] = await db
        .insert(schema.registrationCategory)
        .values({ editionId, ...cleanFee(input), realPayment: input.realPayment ?? false })
        .returning();
      return created;
    },

    async update(actor: Actor, id: string, input: FeeInput) {
      const [current] = await db
        .select({
          editionId: schema.registrationCategory.editionId,
          real: schema.registrationCategory.realPayment,
        })
        .from(schema.registrationCategory)
        .where(eq(schema.registrationCategory.id, id));
      if (!can(actor, "registrations", current?.editionId)) throw new ForbiddenError();
      if (!current) throw new NotFoundError();
      if (input.realPayment || current.real) await assertMayBeReal(db, actor, current.editionId);
      return firstOrNotFound(
        db
          .update(schema.registrationCategory)
          .set({
            ...cleanFee(input),
            ...(input.realPayment === undefined ? {} : { realPayment: input.realPayment }),
          })
          .where(
            and(
              eq(schema.registrationCategory.id, id),
              // A fee an admin made a Real Payment meanwhile is not saved over by someone who may not.
              ...(isAdmin(actor) ? [] : [eq(schema.registrationCategory.realPayment, false)]),
            ),
          )
          .returning(),
      );
    },

    /** Copies another meeting's fees into this one, so a new meeting starts from the last one's list. */
    async copyFrom(actor: Actor, editionId: string, fromEditionId: string) {
      if (!can(actor, "registrations", editionId)) throw new ForbiddenError();
      if (fromEditionId === editionId) {
        throw new ValidationError("Choose another meeting to copy the fees from.");
      }
      // A second copy would double every fee, so one is made only into a meeting that has none yet.
      if ((await byEdition(editionId)).length > 0) {
        throw new ValidationError(ALREADY_HAS_FEES);
      }
      const rows = await byEdition(fromEditionId);
      // The early price and its end date are left out on purpose: that date belongs to the meeting being copied from.
      try {
        await runBatch(db, [
          ...rows.map((row) =>
            db.insert(schema.registrationCategory).values({
              editionId,
              kind: row.kind,
              sponsor: row.sponsor,
              label: row.label,
              description: row.description,
              amountCents: row.amountCents,
              capacity: row.capacity,
              currency: row.currency,
              sortOrder: row.sortOrder,
              active: row.active,
            }),
          ),
          // Two presses can pass the check above together: the batch counts again and the second one is undone.
          db
            .update(schema.registrationCategory)
            .set({ label: sql`NULL` })
            .where(
              and(
                eq(schema.registrationCategory.editionId, editionId),
                sql`(SELECT count(*) FROM registration_category c WHERE c.edition_id = ${editionId}) > ${rows.length}`,
              ),
            ),
        ]);
      } catch (error) {
        const said = `${String(error)} ${String((error as { cause?: unknown }).cause)}`;
        if (!/NOT NULL constraint failed: registration_category\.label/i.test(said)) throw error;
        throw new ValidationError(ALREADY_HAS_FEES);
      }
      return { copied: rows.length };
    },
  };
}
