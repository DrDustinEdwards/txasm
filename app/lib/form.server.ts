import { data, redirect } from "react-router";
// The form body ceiling (read with site-runtime's readForm), and the field parsers the admin actions share. Each
// parser throws ValidationError, in words for the admin, when a field does not parse.
import { fromDateTimeLocal, toDateTimeLocal } from "capsomer/behavior/field";
import {
  AlreadyExistsError,
  DeadlinePassedError,
  FieldErrors,
  NotFoundError,
  ValidationError,
} from "./data-access";
import { MEETING_ZONE } from "./format";
import { type Invitation, INVITATIONS } from "./vocab";

// An action's catch: an error the admin can act on becomes the page's message, any other error is rethrown.
// A refused form with a field in error comes back as `fieldErrors`, every one at once, for the page's summary.
export function formError(error: unknown, extra?: { abstractId: string }) {
  if (error instanceof FieldErrors) return { fieldErrors: error.fields, ...extra };
  if (
    error instanceof ValidationError ||
    error instanceof NotFoundError ||
    error instanceof AlreadyExistsError ||
    error instanceof DeadlinePassedError
  ) {
    return { error: error.message, ...extra };
  }
  throw error;
}

/** A form of text fields: sign-in, an abstract, a review, an admin setting. */
export const FORM_LIMIT = 1024 * 1024;

// A select's or text field's value, trimmed; null when blank.
export function optionalId(value: FormDataEntryValue | null): string | null {
  const raw = String(value ?? "").trim();
  return raw.length > 0 ? raw : null;
}

/** Where an invitation stands; blank is none set, and a word not on the list is refused. */
export function parseInvitation(value: FormDataEntryValue | null): Invitation | null {
  const raw = optionalId(value);
  if (raw === null) return null;
  const known = INVITATIONS.find((status) => status === raw);
  if (!known) throw new ValidationError("Choose an invitation status from the list.");
  return known;
}

export function parseSortOrder(value: FormDataEntryValue | null): number {
  const raw = String(value ?? "0").trim() || "0";
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    throw new ValidationError("Sort order must be a whole number.");
  }
  return n;
}

// A year: a whole number, null when the field is blank. `label` names the field.
export function parseYear(value: FormDataEntryValue | null, label = "Year"): number | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    throw new ValidationError(`${label} must be a whole number.`);
  }
  return n;
}

// A typed Central wall-clock time as the instant it names. The hour daylight saving skips in March (2:30 AM on the
// second Sunday) reads back as another, so it is refused, in words, rather than quietly moved an hour.
function centralMoment(typed: string): Date | null {
  const moment = fromDateTimeLocal(typed, MEETING_ZONE);
  if (!moment) throw new ValidationError("Enter a valid date and time.");
  if (toDateTimeLocal(moment, MEETING_ZONE) !== typed.slice(0, 16)) {
    throw new ValidationError(
      "That time does not exist in Texas: the clocks skip from 2:00 AM to 3:00 AM that day. Choose another time.",
    );
  }
  return moment;
}

// A time typed on a day typed once ("2027-10-14" and "09:30", Central) as the moment it names. Both empty is no time;
// a time without a day cannot be placed.
export function parseTimeOnDay(
  day: FormDataEntryValue | null,
  time: FormDataEntryValue | null,
): Date | null {
  const clock = String(time ?? "").trim();
  if (clock === "") return null;
  const date = String(day ?? "").trim();
  if (date === "") throw new ValidationError("Choose the date these times are on.");
  return centralMoment(`${date}T${clock}`);
}

// A datetime-local value, typed as Central time (the DateTimeField is given the same zone), returned as the UTC
// instant D1 stores, daylight saving included; null when the field is blank.
export function parseDateTime(value: FormDataEntryValue | null): Date | null {
  if (String(value ?? "").trim() === "") return null;
  return centralMoment(String(value).trim());
}

/** An admin list's action: runs the handler its intent names, then goes back to the page. A refusal comes back as the
 * form's error (formError), `suffix` added to the id of each field in it; an intent with no handler is "Unknown action.". */
export async function runAdminIntent(
  intent: string,
  back: string,
  handlers: Record<string, () => Promise<unknown>>,
  suffix = "",
) {
  const handler = Object.hasOwn(handlers, intent) ? handlers[intent] : undefined;
  if (!handler) return data({ error: "Unknown action." }, { status: 400 });
  try {
    await handler();
  } catch (error) {
    const refused = formError(error);
    if (!("fieldErrors" in refused)) return refused;
    return { fieldErrors: refused.fieldErrors.map((f) => ({ ...f, id: `${f.id}${suffix}` })) };
  }
  return redirect(back);
}
