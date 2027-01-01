// Online payment for registrations: which provider is switched on, and the three moves the routes make (start a
// checkout, finish it when the payer comes back, take the provider's webhook). The routes and the registration code
// name no provider; adding one is a file beside paypal.server.ts and a branch in paymentProvider (docs/payments.md).
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Actor, DataAccess } from "../data-access";
import {
  MIXED_CART,
  PaymentBusyError,
  providerOf,
  STILL_CONFIRMING,
  ValidationError,
} from "../data-access";
import { createPayPal } from "./paypal.server";
import { createTestPayment } from "./test-provider.server";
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
  const mode = env.PAYPAL_ENV?.trim().toLowerCase() || "sandbox";
  // A misspelled "live" must not quietly take sandbox payments for real registrations.
  if (mode !== "live" && mode !== "sandbox") {
    logEvent("payment_env_unknown", {}, { level: "error" });
    return null;
  }
  const live = mode === "live";
  return createPayPal({ clientId, clientSecret, webhookId, live }, fetcher);
}

/** The provider online payment would go to, before there is a cart (payChoice): a test meeting's is the pretend one. */
export function onlinePayLabel(env: Env, isTest: boolean): string | null {
  return (isTest ? createTestPayment() : paymentProvider(env))?.label ?? null;
}

/**
 * How a payer's cart for a meeting is paid, for the registration page: the provider's name for the Pay button, and
 * whether it is the pretend one. Decided on the server from the meeting and its fees (PaymentChannel), never from
 * anything the browser sends. Null when nothing can be paid online: no cart, a mixed test cart (the page says so), or the
 * live provider is not set up.
 */
export async function payChoice(
  da: DataAccess,
  env: Env,
  actor: Actor,
  editionId: string,
  testProvider: PaymentProvider = createTestPayment(),
): Promise<{ label: string; pretend: boolean } | { error: string } | null> {
  let channel: Awaited<ReturnType<DataAccess["payments"]["channelFor"]>>;
  try {
    channel = await da.payments.channelFor(actor, editionId);
  } catch (error) {
    if (error instanceof ValidationError) {
      return error.message === MIXED_CART ? { error: MIXED_CART } : null;
    }
    throw error;
  }
  if (channel === "test") return { label: testProvider.label, pretend: true };
  const live = paymentProvider(env);
  return live ? { label: live.label, pretend: false } : null;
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
  live: PaymentProvider | null,
  actor: Actor,
  edition: { id: string; slug: string; name: string },
  origin: string,
  receipt?: SendReceipt,
  testProvider: PaymentProvider = createTestPayment(),
): Promise<{ url: string } | { error: string } | { settled: PaymentOutcome }> {
  // The data layer says what takes this cart's money: the live provider for a real meeting and for a test meeting's cart
  // of Real Payment fees, the Test Payment for the rest, and a mixed cart is refused.
  let channel: "live" | "test";
  try {
    channel = await da.payments.channelFor(actor, edition.id);
  } catch (error) {
    // Only the mixed cart is the payer's to read; "nothing to pay" and the rest are refused as before.
    if (error instanceof ValidationError && error.message === MIXED_CART)
      return { error: MIXED_CART };
    throw error;
  }
  const provider = channel === "test" ? testProvider : live;
  if (!provider) return { error: "Online payment is not available. An organizer records it." };
  try {
    for (const row of await da.payments.openFor(actor, edition.id)) {
      if (providerOf(row) !== provider.id) continue;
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
      // The cart changed between the two reads (a registration added or removed): the payer starts again.
      if (quote.channel !== channel)
        throw new ValidationError("Your registrations changed. Try again.");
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
  live: PaymentProvider | null,
  actor: Actor,
  paymentId: string,
  canceled: boolean,
  receipt?: SendReceipt,
  testProvider: PaymentProvider = createTestPayment(),
): Promise<PaymentOutcome> {
  const { payment, state } = await da.payments.forCapture(actor, paymentId);
  // A payment row says which provider made it (pretend ones the Test Payment): the row decides, not the request.
  const provider = providerOf(payment) === "test" ? testProvider : live;
  if (state === "done") return "paid";
  if (state === "review") return "review";
  // A capture was tried and its end is not known: neither the payer nor this page closes it. The provider's answer does.
  if (state === "waiting" || (canceled && payment.status === "pending")) return "pending";
  if (canceled) {
    await da.payments.markFailed(actor, paymentId);
    return "canceled";
  }
  if (state === "stale" || provider?.id !== providerOf(payment)) return "stale";
  if (!(await da.payments.claimCapture(actor, paymentId))) {
    // Closed or settled since it was read: nothing is taken here, and the row says how it ended.
    const now = await da.payments.forCapture(actor, paymentId);
    return now.state === "done" ? "paid" : now.state === "review" ? "review" : "stale";
  }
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
