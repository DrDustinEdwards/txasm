import { and, count, eq, or, sql } from "drizzle-orm";
import { isEmail } from "@dustinedwards/site-runtime/email";
import * as schema from "../../db/schema";
import { ATTENDEE_LIMITS, MAX_ADDON_QUANTITY } from "../vocab";
import { clipText, type DB } from "./core";
import { deadlinePassed } from "../format";
import type { FieldError } from "../field-errors";

// What a registration costs and whether the places are there: one set of rules for registering and for changing a
// registration afterwards (registration-change.ts), so a changed registration is priced exactly as a new one is.

export type Category = typeof schema.registrationCategory.$inferSelect;

/** What a fee costs now: the early price until its date, the full price after. */
export function priceNow(
  fee: Pick<Category, "amountCents" | "earlyAmountCents" | "earlyUntil">,
  now = Date.now(),
): number {
  const early =
    fee.earlyAmountCents !== null && fee.earlyUntil && !deadlinePassed(fee.earlyUntil, now);
  return early ? (fee.earlyAmountCents as number) : fee.amountCents;
}

/** What a fee costs this registration for a unit it does not hold yet: the price now. A type it holds keeps its own price. */
export function feePrice(
  fee: Pick<Category, "id" | "amountCents" | "earlyAmountCents" | "earlyUntil">,
  now: number,
  held?: Held,
): number {
  if (held?.categoryId === fee.id) return held.attendanceCents;
  return priceNow(fee, now);
}

/** The fees of a meeting a person may choose now. */
export async function activeFees(db: DB, editionId: string): Promise<Category[]> {
  return (
    await db
      .select()
      .from(schema.registrationCategory)
      .where(eq(schema.registrationCategory.editionId, editionId))
  ).filter((fee) => fee.active);
}

/** The attendee's name and address, clipped and checked: every field in error at once, each with the id of its field. */
export function cleanAttendee(input: { firstName: string; lastName: string; email: string }) {
  const firstName = clipText(input.firstName, ATTENDEE_LIMITS.firstName);
  const lastName = clipText(input.lastName, ATTENDEE_LIMITS.lastName);
  const email = (clipText(input.email, ATTENDEE_LIMITS.email) ?? "").toLowerCase();
  const errors: FieldError[] = [];
  if (!firstName) errors.push({ id: "firstName", text: "Enter a first name." });
  if (!lastName) errors.push({ id: "lastName", text: "Enter a last name." });
  if (!isEmail(email)) errors.push({ id: "email", text: "Enter a valid email address." });
  return { firstName, lastName, email, errors };
}

/** What a registration already holds, so a change keeps the price the person agreed to for what stays the same. */
export interface Held {
  categoryId: string;
  /** The price of the registration type: its total less the add-ons. */
  attendanceCents: number;
  /** Add-on id to the units bought and the price each was bought at (more than one when bought at different times). */
  addons: Map<string, Array<{ quantity: number; amountCents: number }>>;
}

interface PricedLine {
  categoryId: string;
  label: string;
  quantity: number;
  amountCents: number;
}

/**
 * The type and add-ons asked for, checked against the meeting's fees and priced: the early price by its date, else the
 * full price. Only an active fee may be chosen. With `held`, a type or add-on the registration already has keeps the
 * price it was bought at (a fee's price is copied to the registration, so a later date or change of price never rewrites
 * it) and may be one that is no longer offered, so `fees` then holds those too; only what is new is priced now.
 */
export function priceSelection(
  fees: Category[],
  input: { categoryId: string; addons?: Record<string, number> },
  now: number,
  held?: Held,
) {
  const fee = fees.find(
    (f) =>
      f.id === input.categoryId &&
      f.kind === "attendance" &&
      (f.active || held?.categoryId === f.id),
  );
  // A negative quantity is refused below, not read as none.
  const wanted = Object.entries(input.addons ?? {}).filter(([, quantity]) => quantity !== 0);
  const addonFee = (id: string) =>
    fees.find((f) => f.id === id && f.kind === "addon" && (f.active || held?.addons.has(id)));
  const unitsHeld = (id: string) =>
    (held?.addons.get(id) ?? []).reduce((sum, bought) => sum + bought.quantity, 0);
  const badAddon = wanted.find(
    ([id, quantity]) =>
      !addonFee(id) ||
      !Number.isInteger(quantity) ||
      quantity < 0 ||
      quantity > MAX_ADDON_QUANTITY ||
      // One no longer offered is kept, never bought more of.
      (!addonFee(id)?.active && quantity > unitsHeld(id)),
  );
  // The units already bought keep the price they were bought at (the cheapest first, when there are several); only units
  // added now pay today's price, so an early price is never given to a unit bought after its date.
  const lines: PricedLine[] = wanted.flatMap(([id, quantity]) => {
    const addon = addonFee(id);
    if (!addon || quantity < 0) return [];
    const own: PricedLine[] = [];
    let left = quantity;
    for (const bought of [...(held?.addons.get(id) ?? [])].sort(
      (a, b) => a.amountCents - b.amountCents,
    )) {
      const units = Math.min(left, bought.quantity);
      if (units <= 0) continue;
      own.push({
        categoryId: addon.id,
        label: addon.label,
        quantity: units,
        amountCents: bought.amountCents,
      });
      left -= units;
    }
    return left > 0
      ? [
          ...own,
          {
            categoryId: addon.id,
            label: addon.label,
            quantity: left,
            amountCents: priceNow(addon, now),
          },
        ]
      : own;
  });
  const attendanceCents = fee ? feePrice(fee, now, held) : 0;
  return {
    fee,
    lines,
    attendanceCents,
    totalCents:
      attendanceCents + lines.reduce((sum, line) => sum + line.amountCents * line.quantity, 0),
    typeError: fee
      ? null
      : ({ id: "categoryId", text: "Choose a registration type." } as FieldError),
    addonError: badAddon
      ? ({
          id: `addon-${badAddon[0]}`,
          text: `Choose a quantity from 0 to ${MAX_ADDON_QUANTITY}.`,
        } as FieldError)
      : null,
  };
}

// How many active registrations hold a fee or add-on.
export const placesHeld = (db: DB) => async (fee: Pick<Category, "id" | "kind">) => {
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

/**
 * The last statement of a registration's batch: when the batch's own write took any limited fee past its capacity,
 * it sets the row's status to null, which the NOT NULL column refuses, so D1 rolls the whole batch back (a batch is
 * one transaction, run with no other write between its statements). The count and the write are one atomic step,
 * so two people taking the last place at the same moment never both get it, and the one refused leaves nothing.
 * The capacity is read as stored, so a limit an organizer changed a moment ago is the one held.
 */
export const refuseOverLimit = (
  db: DB,
  registrationId: string,
  limited: Pick<Category, "id" | "kind">[],
) =>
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

/** Why a limited fee cannot take `quantity` more with `taken` of its places used: full, or how many are left. */
export function noPlaces(
  fee: { label: string; capacity: number | null },
  taken: number,
  quantity: number,
): string | null {
  const left = (fee.capacity ?? 0) - taken;
  if (quantity <= left) return null;
  if (left <= 0) return `${fee.label} is full.`;
  return `${fee.label} has ${left === 1 ? "1 place" : `${left} places`} left.`;
}

/** Whether a batch failed on the statement above (the status column refusing its null). */
export function refusedByBatch(error: unknown) {
  for (let e = error, hops = 0; e && hops < 4; hops += 1) {
    if (e instanceof Error && /NOT NULL constraint failed: registration\.status/i.test(e.message))
      return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}
