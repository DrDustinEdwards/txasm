// Online payment for registrations: which provider is switched on, and the three moves the routes make (start a
// checkout, finish it when the payer comes back, take the provider's webhook). The routes and the registration code
// name no provider; adding one is a file beside paypal.server.ts and a branch in paymentProvider (docs/payments.md).
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Actor, DataAccess } from "../data-access";
import { PaymentBusyError, STILL_CONFIRMING } from "../data-access";
import { createPayPal } from "./paypal.server";
import { type PaymentProvider, PaymentProviderError } from "./provider";
import {
  type PaymentEvents,
  reconcilePayment,
  type SendReceipt,
  settled,
} from "./reconcile.server";

export { handlePaymentWebhook } from "./webhook.server";
export { fillMissingFees, reconcileOpenPayments } from "./reconcile.server";
export type { SendReceipt } from "./reconcile.server";

/** The provider this deployment takes payments with, or null while its secrets are not all set. */
export function paymentProvider(env: Env, fetcher: typeof fetch = fetch): PaymentProvider | null {
  const [clientId, clientSecret, webhookId] = [
    env.PAYPAL_CLIENT_ID,
    env.PAYPAL_CLIENT_SECRET,
    env.PAYPAL_WEBHOOK_ID,
  ].map((value) => value?.trim() ?? "");
  if (!clientId || !clientSecret || !webhookId) return null;
  const live = env.PAYPAL_ENV?.trim().toLowerCase() === "live";
  return createPayPal({ clientId, clientSecret, webhookId, live }, fetcher);
}

const PAYMENT_OUTCOMES = ["paid", "pending", "failed", "stale", "canceled", "review"] as const;
export type PaymentOutcome = (typeof PAYMENT_OUTCOMES)[number];

/**
 * The notice a return names, from the `payment` word on the link. A link anyone can send must not state money that is
 * not there: "paid" shows only when one of the payer's own registrations is paid. The other outcomes say nothing was
 * charged or that someone will check, which is no claim of payment.
 */
export function paymentNoticeFor(
  outcome: string | null,
  mine: ReadonlyArray<{ paymentStatus: string }>,
): PaymentOutcome | null {
  const known = PAYMENT_OUTCOMES.find((value) => value === outcome) ?? null;
  if (known === "paid" && !mine.some((row) => row.paymentStatus === "paid")) return null;
  return known;
}

/** The page a payer leaves from and comes back to, and the return route under it. */
export const registerPath = (slug: string) => `/meetings/${slug}/register`;
const returnPath = (slug: string) => `${registerPath(slug)}/payment`;

/**
 * Opens a checkout for everything the actor owes for the meeting and returns where to send them. Every earlier
 * attempt that has not ended is settled with the provider first, so a second checkout never starts while the first
 * may have taken the money: "settled" means one of them turned out paid, and the page shows it.
 */
export async function startCheckout(
  da: DataAccess,
  events: PaymentEvents,
  provider: PaymentProvider,
  actor: Actor,
  edition: { id: string; slug: string; name: string },
  origin: string,
  receipt?: SendReceipt,
): Promise<{ url: string } | { error: string } | { settled: PaymentOutcome }> {
  try {
    for (const row of await da.payments.openFor(actor, edition.id)) {
      if (row.provider !== provider.id) continue;
      const found = await reconcilePayment(events, provider, row, receipt);
      if (found.state === "paid" || found.state === "review") return { settled: found.state };
      if (found.state === "pending") return { error: STILL_CONFIRMING };
      // Never approved and for exactly what is owed now: the payer goes back to the same checkout.
      if (found.state === "open" && found.approveUrl && row.current)
        return { url: found.approveUrl };
    }
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    logEvent("payment_provider_error", { reason: error.message }, { level: "error" });
    return {
      error: `We could not reach ${provider.label} to check your earlier payment. Try again in a few minutes.`,
    };
  }
  try {
    const { approveUrl } = await da.payments.start(actor, edition.id, async (quote) => {
      const back = new URL(returnPath(edition.slug), origin);
      back.searchParams.set("payment", quote.paymentId);
      const checkout = await provider.createCheckout({
        reference: quote.paymentId,
        amountCents: quote.amountCents,
        currency: quote.currency,
        description: `${edition.name}: ${quote.count === 1 ? "1 registration" : `${quote.count} registrations`}`,
        returnUrl: back.href,
        cancelUrl: `${back.href}&canceled=1`,
      });
      return { provider: provider.id, ...checkout };
    });
    return { url: approveUrl };
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    logEvent("payment_provider_error", { reason: error.message }, { level: "error" });
    return { error: `We could not reach ${provider.label}. Nothing was charged. Try again.` };
  }
}

/** The payer is back from the provider: take the money if the attempt still stands, and say how it ended. */
export async function finishCheckout(
  da: DataAccess,
  provider: PaymentProvider | null,
  actor: Actor,
  paymentId: string,
  canceled: boolean,
  receipt?: SendReceipt,
): Promise<PaymentOutcome> {
  const { payment, state } = await da.payments.forCapture(actor, paymentId);
  if (state === "done") return "paid";
  if (state === "review") return "review";
  // A capture was tried and its end is not known: neither the payer nor this page closes it. The provider's answer does.
  if (state === "waiting" || (canceled && payment.status === "pending")) return "pending";
  if (canceled) {
    await da.payments.markFailed(actor, paymentId);
    return "canceled";
  }
  if (state === "stale" || provider?.id !== payment.provider) return "stale";
  let result: Awaited<ReturnType<PaymentProvider["capture"]>>;
  try {
    result = await provider.capture(payment.providerOrderId);
  } catch (error) {
    if (!(error instanceof PaymentProviderError)) throw error;
    // Unknown whether the money moved: the attempt stays open for the webhook or another try.
    logEvent("payment_provider_error", { reason: error.message }, { level: "error" });
    await da.payments.markPending(actor, paymentId);
    return "pending";
  }
  if (result.status === "pending") {
    await da.payments.markPending(actor, paymentId);
    return "pending";
  }
  if (result.status === "failed") {
    await da.payments.markRefused(actor, paymentId);
    return "failed";
  }
  try {
    return await settled(await da.payments.complete(actor, paymentId, result), paymentId, receipt);
  } catch (error) {
    if (!(error instanceof PaymentBusyError)) throw error;
    // The payer was charged and the registrations kept changing under the record: say it is being confirmed (the
    // webhook and the scheduled check record it), never a raw error.
    await da.payments.markPending(actor, paymentId);
    return "pending";
  }
}
