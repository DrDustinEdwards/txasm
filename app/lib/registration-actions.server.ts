// What an organizer posts about one registration or several, in one place: the Registrations list and a registration's
// own page both post here (record a payment, record a refund, cancel, restore, check in), and the list's ticked rows
// check in together.
import { readForm } from "@dustinedwards/site-runtime/body";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireRegistrations } from "./auth.server";
import { getDataAccess, ValidationError } from "./data-access";
import { notifyRegistration } from "./notify.server";
import type { Actor, DataAccess } from "./data-access";
import { FORM_LIMIT, formError } from "./form.server";
import { overLimit, RATES, TOO_MANY } from "./rate-limits.server";
import { parseRefundAmount } from "./registration-form.server";
import type { PaymentMethod } from "./vocab";

async function runRegistrationAction(
  da: DataAccess,
  env: Env,
  actor: Actor,
  editionId: string,
  form: FormData,
) {
  const { registrations } = da;
  const id = String(form.get("registrationId") ?? "");
  const intent = String(form.get("intent") ?? "");
  const revision = form.has("revision") ? String(form.get("revision")) : undefined;
  try {
    // Ticked rows are checked against the meeting one by one as they are checked in.
    if (id) await registrations.requireInEdition(actor, editionId, id);
    if (intent === "paid") {
      const cents = await registrations.markPaid(actor, id, {
        method: String(form.get("method") ?? "") as PaymentMethod,
        ref: String(form.get("ref") ?? ""),
        revision,
      });
      if (cents > 0) await notifyRegistration(env, id, "paid", cents);
    } else if (intent === "unpaid" || intent === "refunded" || intent === "waived") {
      const cents = await registrations.setPayment(actor, id, intent);
      if (cents > 0) await notifyRegistration(env, id, "refunded", cents);
    } else if (intent === "cancel" || intent === "restore") {
      const changed = await registrations.setStatus(
        actor,
        id,
        intent === "cancel" ? "canceled" : "active",
      );
      if (changed) await notifyRegistration(env, id, intent === "cancel" ? "canceled" : "restored");
    } else if (intent === "refundReturned") {
      if (await overLimit(env, `register:${actor.userId}`, RATES.register))
        return { error: TOO_MANY };
      const cents = parseRefundAmount(form);
      const payment = form.get("payment");
      await registrations.recordRefund(
        actor,
        id,
        cents,
        payment === null ? undefined : String(payment) || null,
        revision,
      );
      await notifyRegistration(env, id, "refunded", cents);
    } else if (intent === "checkin" || intent === "checkout") {
      await registrations.checkIn(actor, editionId, id, intent === "checkin");
    } else if (intent === "bulkCheckin") {
      return await checkInMany(da, actor, editionId, form.getAll("ids").map(String));
    } else {
      return { error: "Unknown action." };
    }
  } catch (error) {
    return formError(error);
  }
  return { ok: "Saved." };
}

/** Checks in every ticked registration that can arrive (an active one not already in), and says what became of each. */
export async function checkInMany(da: DataAccess, actor: Actor, editionId: string, ids: string[]) {
  const counts = { done: 0, already: 0, canceled: 0, failed: 0 };
  for (const id of ids.slice(0, 200)) {
    try {
      const arrived = await da.registrations.checkIn(actor, editionId, id, true);
      counts[arrived ? "done" : "already"] += 1;
    } catch (error) {
      counts[error instanceof ValidationError ? "canceled" : "failed"] += 1;
    }
  }
  const said = [
    `${counts.done} checked in`,
    counts.already > 0 ? `${counts.already} already in` : "",
    counts.canceled > 0 ? `${counts.canceled} canceled` : "",
    counts.failed > 0 ? `${counts.failed} not saved, so try again` : "",
  ];
  const text = `${said.filter(Boolean).join("; ")}.`;
  return counts.done + counts.already === 0 ? { error: text } : { ok: text };
}

// The route action both pages export.
export async function registrationAction({
  request,
  context,
  params,
}: {
  request: Request;
  context: { get: (key: typeof cloudflareContext) => { env: Env } };
  params: { editionId: string };
}) {
  const { actor } = await requireRegistrations(request, params.editionId);
  const { env } = context.get(cloudflareContext);
  return runRegistrationAction(
    getDataAccess(env),
    env,
    actor,
    params.editionId,
    await readForm(request, FORM_LIMIT),
  );
}
