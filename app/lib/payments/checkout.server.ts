// Online payment for registrations: which provider is switched on, and the three moves the routes make (start a
// checkout, finish it when the payer comes back, take the provider's webhook). The routes and the registration code
// name no provider; adding one is a file beside paypal.server.ts and a branch in paymentProvider (docs/payments.md).
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Actor, DataAccess, SettleOutcome } from "../data-access";
import type { getPaymentEvents } from "../data-access";
import { createPayPal } from "./paypal.server";
import { type PaymentProvider, PaymentProviderError, WebhookRefusedError } from "./provider";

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

/** Mails the payer that a payment was received (notify.server.ts's notifyPayment, given by the route). */
export type SendReceipt = (paymentId: string) => Promise<void>;

/** Called once per payment, by whichever of the return and the webhook completes it. */
async function settled(
  outcome: SettleOutcome,
  paymentId: string,
  receipt: SendReceipt | undefined,
): Promise<PaymentOutcome> {
  // Money was taken, for an amount other than the one owed: an organizer settles it, so it is neither paid nor failed.
  if (outcome === "mismatch") return "review";
  if (outcome === "completed") await paid(paymentId, receipt);
  return "paid";
}

async function paid(paymentId: string, receipt: SendReceipt | undefined): Promise<void> {
  logEvent("payment_completed", { payment: paymentId });
  await receipt?.(paymentId);
}

/** Opens a checkout for everything the actor owes for the meeting and returns where to send them. */
export async function startCheckout(
  da: DataAccess,
  provider: PaymentProvider,
  actor: Actor,
  edition: { id: string; slug: string; name: string },
  origin: string,
): Promise<{ url: string } | { error: string }> {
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
    await da.payments.markFailed(actor, paymentId);
    return "failed";
  }
  return settled(await da.payments.complete(actor, paymentId, result), paymentId, receipt);
}

/**
 * One webhook delivery. 400 when the signature does not hold; 200 for everything the provider need not send again,
 * including events about payments this site does not know; a thrown error (500) asks the provider to retry.
 */
export async function handlePaymentWebhook(
  events: ReturnType<typeof getPaymentEvents>,
  provider: PaymentProvider | null,
  named: string | undefined,
  request: Request,
  receipt?: SendReceipt,
): Promise<Response> {
  if (!provider || provider.id !== named) return new Response("Not found", { status: 404 });
  let event: Awaited<ReturnType<PaymentProvider["readWebhook"]>>;
  try {
    event = await provider.readWebhook(request);
  } catch (error) {
    if (!(error instanceof WebhookRefusedError)) throw error;
    logEvent("payment_webhook_refused", { provider: provider.id }, { level: "warn" });
    return new Response("Signature not verified", { status: 400 });
  }
  let outcome: string = event.kind;
  if (event.kind === "completed") {
    const result = await events.completed(provider.id, event.orderId, event);
    if (result.outcome === "completed") await paid(result.paymentId, receipt);
    outcome = result.outcome;
  } else if (event.kind === "failed") {
    await events.failed(provider.id, event.orderId);
  } else if (event.kind === "refunded") {
    outcome = await events.refunded(provider.id, event.captureId, event.refundedCents);
  }
  logEvent("payment_webhook", { provider: provider.id, kind: event.kind, outcome });
  return new Response(null, { status: 204 });
}
