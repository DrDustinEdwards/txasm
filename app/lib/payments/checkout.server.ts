// Online payment for registrations: which provider is switched on, and the three moves the routes make (start a
// checkout, finish it when the payer comes back, take the provider's webhook). The routes and the registration code
// name no provider; adding one is a file beside paypal.server.ts and a branch in paymentProvider (docs/payments.md).
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Actor, DataAccess, Payment, SettleOutcome } from "../data-access";
import type { getPaymentEvents } from "../data-access";
import { PaymentBusyError, STILL_CONFIRMING } from "../data-access";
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

type PaymentEvents = ReturnType<typeof getPaymentEvents>;

// How long one scheduled check keeps asking the provider, inside the job's 50 seconds (cron.server.ts).
const CHECK_BUDGET_MS = 30_000;

/** How one open attempt stands once the provider has been asked about it. */
type Reconciled =
  // `found`: the provider had already taken the money and the site had no record of it.
  | { state: "paid" | "review" | "pending" | "failed"; found?: boolean }
  // Not approved yet: the payer can still approve it at approveUrl.
  | { state: "open"; approveUrl: string };

/**
 * Asks the provider where an open attempt stands and brings the site's record in line: a capture the site never heard
 * of is recorded, an approved checkout that is still owed is captured, one the provider no longer holds is closed.
 * This is what stands behind the webhook: a lost delivery, or a payer who approved and closed the tab, ends here.
 * Throws PaymentProviderError when the provider cannot be asked; nothing is changed then.
 */
async function reconcilePayment(
  events: PaymentEvents,
  provider: PaymentProvider,
  row: Payment,
  receipt?: SendReceipt,
): Promise<Reconciled> {
  const order = await provider.readOrder(row.providerOrderId);
  if (order.state === "open") {
    // Never approved, so nothing was taken: an attempt held as pending (its capture call failed) is open again.
    await events.stillOpen(row);
    return order;
  }
  if (order.state === "gone") {
    await events.failed(provider.id, row.providerOrderId);
    return { state: "failed" };
  }
  let result = order.state === "captured" ? order.result : null;
  if (!result) {
    // Approved and not taken. Money is taken only for what is still owed, exactly as when the payer returns.
    if (!(await events.owed(row))) {
      await events.failed(provider.id, row.providerOrderId);
      return { state: "failed" };
    }
    result = await provider.capture(row.providerOrderId);
  }
  if (result.status === "pending") {
    await events.pending(provider.id, row.providerOrderId);
    return { state: "pending" };
  }
  if (result.status === "failed") {
    await events.failed(provider.id, row.providerOrderId);
    return { state: "failed" };
  }
  const { outcome } = await events.completed(provider.id, row.providerOrderId, result);
  if (outcome === "unknown") return { state: "failed" };
  const state = (await settled(outcome, row.id, receipt)) === "review" ? "review" : "paid";
  return { state, found: order.state === "captured" && outcome !== "already" };
}

/**
 * The scheduled check (cron.server.ts): every attempt that has not ended and is at least `quietMs` old is reconciled.
 * A payment found already taken at the provider means its webhook never arrived, which is logged as an error so a
 * wrong webhook setting does not stay silent.
 */
export async function reconcileOpenPayments(
  events: PaymentEvents,
  provider: PaymentProvider,
  quietMs: number,
  receipt?: SendReceipt,
  budgetMs = CHECK_BUDGET_MS,
) {
  const counts = { checked: 0, paid: 0, failed: 0, unreachable: 0, errors: 0 };
  const until = Date.now() + budgetMs;
  let fault: unknown;
  for (const row of await events.unsettled(quietMs)) {
    if (row.provider !== provider.id) continue;
    // Out of time, or the provider is down: the rest wait for the next run, which starts with the longest unasked.
    if (Date.now() > until || counts.unreachable > 0) break;
    counts.checked += 1;
    try {
      const done = await reconcilePayment(events, provider, row, receipt);
      if (done.state === "paid" || done.state === "review") {
        counts.paid += 1;
        // Taken at the provider with no record here: its webhook was late or never came.
        if (done.found) logEvent("payment_found_by_check", { payment: row.id }, { level: "warn" });
      } else if (done.state === "failed") counts.failed += 1;
    } catch (error) {
      if (error instanceof PaymentProviderError) {
        counts.unreachable += 1;
        logEvent("payment_provider_error", { reason: error.message }, { level: "error" });
        continue;
      }
      // One attempt that cannot be settled does not hold up the others; the run still fails, so it is seen.
      counts.errors += 1;
      fault ??= error;
      logEvent("payment_check_failed", { payment: row.id }, { level: "error" });
    }
  }
  if (fault) throw fault;
  return counts;
}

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

/**
 * One webhook delivery. 400 when the signature does not hold; 200 for everything the provider need not send again,
 * including events about payments this site does not know; a thrown error (500) asks the provider to retry.
 */
export async function handlePaymentWebhook(
  events: PaymentEvents,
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
    // Every delivery refused means a wrong webhook id or a forger; either way someone must look.
    logEvent("payment_webhook_refused", { provider: provider.id }, { level: "error" });
    return new Response("Signature not verified", { status: 400 });
  }
  let outcome: string = event.kind;
  if (event.kind === "completed") {
    const result = await events.completed(provider.id, event.orderId, event);
    if (result.outcome === "completed") await paid(result.paymentId, receipt);
    outcome = result.outcome;
  } else if (event.kind === "failed") {
    await events.failed(provider.id, event.orderId);
  } else if (event.kind === "pending") {
    await events.pending(provider.id, event.orderId);
  } else if (event.kind === "approved") {
    // The payer approved: take the money now, whether or not they come back to the site. A provider that cannot be
    // reached throws, and the 500 has the delivery sent again.
    const row = await events.byOrder(provider.id, event.orderId);
    const open = row?.status === "created" || row?.status === "pending";
    outcome =
      row && open ? (await reconcilePayment(events, provider, row, receipt)).state : "unknown";
  } else if (event.kind === "refunded") {
    const refund = {
      id: event.refundId,
      amountCents: event.refundAmountCents,
      cumulative: event.cumulative,
    };
    outcome = await events.refunded(provider.id, event.captureId, event.refundedCents, refund);
    if (outcome === "unknown") {
      // A refund of a capture the site has not recorded: its completion may still be on the way. The provider says
      // which checkout the capture belongs to; if it is one of ours, it is settled first and the refund applied.
      const orderId = await provider.orderOfCapture(event.captureId);
      const row = orderId ? await events.byOrder(provider.id, orderId) : undefined;
      if (row) {
        await reconcilePayment(events, provider, row, receipt);
        outcome = await events.refunded(provider.id, event.captureId, event.refundedCents, refund);
      }
    }
  }
  // Money the provider reports that no record here matches is never passed over quietly.
  const lost = outcome === "unknown" && event.kind !== "approved";
  logEvent(
    "payment_webhook",
    { provider: provider.id, kind: event.kind, outcome },
    lost ? { level: "error" } : undefined,
  );
  return new Response(null, { status: 204 });
}
