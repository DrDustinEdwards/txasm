// The registration forms' field parsers, shared by the routes that post them.
import { parseMoneyInput } from "@dustinedwards/site-runtime/money";
import { ValidationError } from "./data-access";
import type { FeeInput } from "./data-access/registration-fees";
import type { RegistrationInput } from "./data-access/registrations";
import type { ChangeInput, PersonInput } from "./data-access/registration-change-types";
import { optionalId, parseDateTime, parseSortOrder } from "./form.server";
import { REGISTRATION_KINDS, type RegistrationKind } from "./vocab";

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** A typed dollar amount as whole cents, null when blank and not required. `what` names it in the refusal. */
export function money(
  form: FormData,
  name: string,
  what: string,
  required: boolean,
): number | null {
  const raw = field(form, name);
  if (!raw && !required) return null;
  // Cents are the smallest unit: "12.345" is refused rather than quietly rounded to 12.35.
  if ((raw.split(".")[1] ?? "").replace(/0+$/, "").length > 2) {
    throw new ValidationError(`Enter ${what} in dollars and cents, like 12.50.`);
  }
  const cents = parseMoneyInput(raw, "usd");
  if (cents === null) throw new ValidationError(`Enter ${what} of zero or more dollars.`);
  return cents;
}

/** The amount an organizer says was refunded, in cents. */
export const parseRefundAmount = (form: FormData): number =>
  money(form, "amount", "the amount refunded", true) ?? 0;

/** The total an organizer sets for a registration, in cents, and the reason they give. */
export const parseTotalAdjustment = (form: FormData) => ({
  totalCents: money(form, "total", "the new total", true) ?? 0,
  note: field(form, "note"),
});

export function parseFee(form: FormData): FeeInput {
  const kind = field(form, "kind") as RegistrationKind;
  if (!REGISTRATION_KINDS.includes(kind)) throw new ValidationError("Choose a kind.");
  const capacity = field(form, "capacity");
  return {
    kind,
    label: field(form, "label"),
    description: optionalId(form.get("description")),
    amountCents: money(form, "fee", "a price", true) as number,
    earlyAmountCents: money(form, "earlyFee", "an early price", false),
    earlyUntil: parseDateTime(form.get("earlyUntil")),
    capacity: capacity ? Number(capacity) : null,
    sortOrder: parseSortOrder(form.get("sortOrder")),
    active: form.get("active") != null,
    // The Real Payment box is on the form only for an admin in a test meeting; a form without it leaves the fee as it was.
    realPayment: form.get("realPaymentShown") != null ? form.get("realPayment") != null : undefined,
  };
}

/** The type and add-ons of a form. Add-ons post as `addon:<id>` with a quantity. */
export function parseChange(form: FormData): ChangeInput {
  const addons: Record<string, number> = {};
  for (const [name, value] of form.entries()) {
    if (name.startsWith("addon:")) addons[name.slice(6)] = Number(value) || 0;
  }
  return { categoryId: field(form, "categoryId"), addons };
}

/** The new person of a hand-over. */
export function parsePerson(form: FormData): PersonInput {
  return {
    firstName: field(form, "firstName"),
    lastName: field(form, "lastName"),
    email: field(form, "email"),
    institution: field(form, "institution"),
  };
}

/** The attendee form. */
export function parseRegistration(form: FormData): RegistrationInput {
  const { categoryId, addons } = parseChange(form);
  return {
    categoryId,
    firstName: field(form, "firstName"),
    lastName: field(form, "lastName"),
    email: field(form, "email"),
    institution: field(form, "institution"),
    badgeName: field(form, "badgeName"),
    dietary: field(form, "dietary"),
    accessNeeds: field(form, "accessNeeds"),
    emergencyContact: field(form, "emergencyContact"),
    photoOk: form.get("photoOk") != null,
    addons,
  };
}
