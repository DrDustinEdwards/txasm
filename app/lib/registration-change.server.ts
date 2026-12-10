// What the two change pages post, in one place: the registrant's (My Registrations) and an organizer's (the meeting's
// registrations). A change is asked in two steps: "review" says what it would do to the money, "confirm" makes it.
import { notifyRegistration } from "~/lib/notify.server";
import type { Actor, DataAccess } from "~/lib/data-access";
import type { FieldError } from "~/lib/field-errors";
import { formError } from "~/lib/form.server";
import { parseChange, parsePerson } from "~/lib/registration-form.server";
import type { ChangeQuote } from "~/lib/data-access/registration-change";

export type ChangeResult =
  | { review: { quote: ChangeQuote; input: ReturnType<typeof parseChange> } }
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
  try {
    if (intent === "review") {
      const input = parseChange(form);
      return {
        review: { quote: await da.registrationChanges.quote(actor, registrationId, input), input },
      };
    }
    if (intent === "confirm") {
      await da.registrationChanges.change(actor, registrationId, parseChange(form));
      await notifyRegistration(env, registrationId, "changed");
      return { ok: "The registration is changed.", changed: true };
    }
    if (intent === "handover") {
      try {
        await da.registrationChanges.handOver(actor, registrationId, parsePerson(form));
      } catch (error) {
        return { ...formError(error), values: parsePerson(form) };
      }
      await notifyRegistration(env, registrationId, "changed");
      return { ok: "The registration is handed over.", changed: true };
    }
    return { error: "Unknown action." };
  } catch (error) {
    return formError(error);
  }
}
