// What stands behind the webhook (docs/payments.md): the one place an open attempt is brought in line with what the
// provider says, the scheduled check that runs it, and the moves every path makes once a payment settles.
import { logEvent } from "@dustinedwards/site-runtime/log";
import type { Payment, SettleOutcome, getPaymentEvents } from "../data-access";
import type { PaymentOutcome } from "./checkout.server";
import { type PaymentProvider, PaymentProviderError } from "./provider";

/**
 * What a payment's mail is about. "received" is the payer's receipt; duplicate, mismatch, orphan, denied, and closed are the payer's
 * notices of what went wrong; the dispute kinds and "reversed" go to the organizers (notify.server.ts).
 */
export type PaymentNoticeKind =
  | "received"
  | "duplicate"
  | "mismatch"
  | "orphan"
  | "denied"
  | "closed"
  | "dispute_opened"
  | "dispute_resolved"
  | "reversed";

/** Sends one payment mail (notify.server.ts's notifyPayment, given by the route). Never throws. */
/** `caseId` names the dispute or reversal an organizer notice is about (a payment can have several). */
export type SendReceipt = (
  paymentId: string,
  kind?: PaymentNoticeKind,
  caseId?: string,
) => Promise<void>;

/**
 * Called once per payment, by whichever of the return, the webhook and the scheduled check settles it (`settle` answers
 * "already" to every later one): the payer's receipt, or the notice of what went wrong with it.
 */
export async function settled(
  outcome: SettleOutcome,
  paymentId: string,
  receipt: SendReceipt | undefined,
): Promise<PaymentOutcome> {
  // Money was taken, for an amount other than the one owed: an organizer settles it, so it is neither paid nor failed.
  if (outcome === "mismatch") {
    await receipt?.(paymentId, "mismatch");
    return "review";
  }
  if (outcome === "completed") await paid(paymentId, receipt);
  if (outcome === "duplicate" || outcome === "orphan") await receipt?.(paymentId, outcome);
  return "paid";
}

async function paid(paymentId: string, receipt: SendReceipt | undefined): Promise<void> {
  logEvent("payment_completed", { payment: paymentId });
  await receipt?.(paymentId);
}

export type PaymentEvents = ReturnType<typeof getPaymentEvents>;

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
export async function reconcilePayment(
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
  // An approved payment that takes nothing, refused by the provider or no longer owed: the payer is told, since they are
  // not on a page that says so.
  const ended = async (why: "denied" | "closed") => {
    const id = await events.failed(provider.id, row.providerOrderId);
    if (id) await receipt?.(id, why);
    return { state: "failed" } as const;
  };
  let result = order.state === "captured" ? order.result : null;
  if (!result) {
    // Approved and not taken. Money is taken only for what is still owed, exactly as when the payer returns.
    if (!(await events.owed(row))) return ended("closed");
    // Pending first, so a stop in between leaves it as money that may have moved.
    await events.pending(provider.id, row.providerOrderId);
    result = await provider.capture(row.providerOrderId);
  }
  if (result.status === "pending") {
    await events.pending(provider.id, row.providerOrderId);
    return { state: "pending" };
  }
  if (result.status === "failed") return ended("denied");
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
  for (const row of await events.unsettled(provider.id, quietMs)) {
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
        // To the back of the line: an order the provider always refuses to read does not stop every later run at it.
        await events.checkFailed(row).catch(() => undefined);
        continue;
      }
      // One attempt that cannot be settled does not hold up the others; the run still fails, so it is seen.
      counts.errors += 1;
      fault ??= error;
      logEvent("payment_check_failed", { payment: row.id }, { level: "error" });
      // To the back of the line, so the same few failing attempts are not all a run ever asks about.
      await events.checkFailed(row).catch(() => undefined);
    }
  }
  if (fault) throw fault;
  return counts;
}

// How many captured payments without a fee one scheduled check asks the provider about.
const FEES_BUDGET_MS = 15_000;
const FEES_PER_RUN = 5;

/**
 * Fills the fee and net of payments recorded before they were kept, from the provider's own record of each capture (a
 * refunded one included). It works inside its own time: no new capture is asked about once `budgetMs` has passed, so it
 * cannot hold up the check that runs it, and the first provider failure of any kind ends it, so a provider that is down
 * is asked once, not once for each payment. What was filled stands; a payment asked about and given no figures goes to
 * the back of the line for a day. Returns how many were filled and whether a failure stopped it.
 */
export async function fillMissingFees(
  events: PaymentEvents,
  provider: PaymentProvider,
  { limit = FEES_PER_RUN, budgetMs = FEES_BUDGET_MS, now = Date.now } = {},
) {
  const started = now();
  let filled = 0;
  for (const row of await events.withoutFees(provider.id, limit)) {
    if (!row.providerCaptureId) continue;
    if (now() - started >= budgetMs) return { filled, stopped: "time" as const };
    let figures;
    try {
      figures = await provider.feesOfCapture(row.providerCaptureId);
    } catch {
      // Asked, so a capture whose lookup always fails does not stay first in line.
      await events.askedFees(row.id).catch(() => undefined);
      return { filled, stopped: "provider" as const };
    }
    if (figures && figures.feeCents !== null) {
      await events.fillFees(row.id, figures);
      filled += 1;
    }
    await events.askedFees(row.id);
  }
  return { filled, stopped: null };
}
