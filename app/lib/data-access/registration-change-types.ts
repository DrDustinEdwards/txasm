import type * as schema from "../../db/schema";
import type { Held } from "./registration-pricing";
import { ValidationError } from "./core";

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

/**
 * The person confirms the price they were shown: when the total, or what is kept past the refund date, has moved since
 * (an early price ended, a fee changed, the refund date passed), the fresh quote goes back to them and nothing is written.
 */
export function refuseMovedPrice(quote: ChangeQuote, totalCents?: number, keptCents?: number) {
  if (
    (totalCents !== undefined && totalCents !== quote.toTotalCents) ||
    (keptCents !== undefined && keptCents !== quote.keptCents)
  ) {
    throw new PriceMovedError(quote);
  }
}

export const MESSAGES = {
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
  realPayment:
    "This registration is paid, and that type takes its payment another way. Ask an organizer to make this change.",
};

// Units by fee: a fee bought at two prices is two lines.
export const wantedUnits = (lines: Array<{ categoryId: string; quantity: number }>) => {
  const by = new Map<string, number>();
  for (const line of lines) by.set(line.categoryId, (by.get(line.categoryId) ?? 0) + line.quantity);
  return by;
};

// What the registration holds, so what stays the same keeps its price.
export const heldOf = (row: Registration, items: Item[]): Held => {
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
