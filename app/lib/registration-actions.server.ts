// What an organizer posts about one registration or several, in one place: the Registrations list and a registration's
// own page both post here (record a payment, record a refund, cancel, restore, check in), and the list's ticked rows
// check in together.
import { readForm } from "@dustinedwards/site-runtime/body";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireRegistrations } from "./auth.server";
import { getDataAccess } from "./data-access";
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
  try {
    if (intent === "paid") {
      await registrations.markPaid(actor, id, {
        method: String(form.get("method") ?? "") as PaymentMethod,
        ref: String(form.get("ref") ?? ""),
      });
      await notifyRegistration(env, id, "paid");
    } else if (intent === "unpaid" || intent === "refunded" || intent === "waived") {
      await registrations.setPayment(actor, id, intent);
    } else if (intent === "cancel" || intent === "restore") {
      await registrations.setStatus(actor, id, intent === "cancel" ? "canceled" : "active");
      if (intent === "cancel") await notifyRegistration(env, id, "canceled");
    } else if (intent === "refundReturned") {
      if (await overLimit(env, `register:${actor.userId}`, RATES.register))
        return { error: TOO_MANY };
      await registrations.recordRefund(actor, id, parseRefundAmount(form));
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

/** Checks in every ticked registration that can arrive (an active one not already in), and says how many that was. */
async function checkInMany(da: DataAccess, actor: Actor, editionId: string, ids: string[]) {
  let done = 0;
  const left: string[] = [];
  for (const id of ids.slice(0, 200)) {
    try {
      await da.registrations.checkIn(actor, editionId, id, true);
      done += 1;
    } catch {
      left.push(id);
    }
  }
  if (done === 0) return { error: "None of the ticked registrations could be checked in." };
  return {
    ok: `${done} checked in${left.length > 0 ? `; ${left.length} could not be (canceled)` : ""}.`,
  };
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
