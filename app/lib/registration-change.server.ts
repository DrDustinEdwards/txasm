// What the two change pages post, in one place: the registrant's (My Registrations) and an organizer's (the meeting's
// registrations). A change is asked in two steps: "review" says what it would do to the money, "confirm" makes it.
import { notifyRegistration } from "./notify.server";
import { type Actor, type DataAccess, getNotices } from "./data-access";
import type { FieldError } from "./field-errors";
import { formError } from "./form.server";
import { overLimit, RATES, TOO_MANY } from "./rate-limits.server";
import { parseChange, parsePerson, parseTotalAdjustment } from "./registration-form.server";
import { PriceMovedError, type ChangeQuote } from "./data-access/registration-change-types";

export type ChangeResult =
  | { review: { quote: ChangeQuote; input: ReturnType<typeof parseChange> }; error?: string }
  | { ok: string; changed: true }
  | { values: ReturnType<typeof parsePerson>; error?: string; fieldErrors?: FieldError[] }
  | ReturnType<typeof formError>;

export async function runChange(
  da: DataAccess,
  env: Env,
  actor: Actor,
  registrationId: string,
  form: FormData,
): Promise<ChangeResult> {
  const intent = String(form.get("intent") ?? "");
  // Every step counts, for the person asking and for an organizer alike: a review prices, a confirm moves money, a
  // hand-over sends mail.
  if (await overLimit(env, `register:${actor.userId}`, RATES.register)) return { error: TOO_MANY };
  try {
    if (intent === "review") {
      const input = parseChange(form);
      return {
        review: { quote: await da.registrationChanges.quote(actor, registrationId, input), input },
      };
    }
    if (intent === "confirm") {
      const input = parseChange(form);
      // The total the person was shown: a price that moved since asks again, with the new one, instead of charging it.
      const reviewed = Number(form.get("reviewedTotal"));
      const kept = String(form.get("reviewedKept") ?? "");
      try {
        await da.registrationChanges.change(
          actor,
          registrationId,
          input,
          Date.now(),
          Number.isInteger(reviewed) && String(form.get("reviewedTotal") ?? "") !== ""
            ? reviewed
            : -1,
          // What the review said would be kept past the refund date: a date that passed since asks again too.
          /^\d+$/.test(kept) ? Number(kept) : undefined,
        );
      } catch (error) {
        if (!(error instanceof PriceMovedError)) throw error;
        return { review: { quote: error.quote, input }, error: error.message };
      }
      await notifyRegistration(env, registrationId, "changed");
      return { ok: "The registration is changed.", changed: true };
    }
    if (intent === "adjust") {
      await da.registrationAdjust.adjustTotal(actor, registrationId, parseTotalAdjustment(form));
      await notifyRegistration(env, registrationId, "changed");
      return { ok: "The total is changed.", changed: true };
    }
    if (intent === "handover") {
      // Read before the write: the notice goes to whoever managed it until now, never to the address just typed.
      const gaveUp = await getNotices(env).registration(registrationId);
      try {
        await da.registrationChanges.handOver(actor, registrationId, parsePerson(form));
      } catch (error) {
        return { ...formError(error), values: parsePerson(form) };
      }
      await notifyRegistration(env, registrationId, "changed", undefined, gaveUp);
      return { ok: "The registration is handed over.", changed: true };
    }
    return { error: "Unknown action." };
  } catch (error) {
    return formError(error);
  }
}
