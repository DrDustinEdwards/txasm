// What registration needs from a payment provider, and nothing a provider calls it. PayPal is paypal.server.ts; a
// second provider (Stripe) is another file with the same calls. See docs/payments.md.

/** `test` is the Test Payment (test-provider.server.ts): no network and no money, for a test meeting's fees only. */
export type PaymentProviderId = "paypal" | "stripe" | "test";

export interface CheckoutRequest {
  /** The site's own id for this attempt (payment.id). Sent to the provider so its records point back here. */
  reference: string;
  amountCents: number;
  currency: string;
  description: string;
  returnUrl: string;
  cancelUrl: string;
}

export interface Checkout {
  /** The provider's id for the checkout: a PayPal order, a Stripe Checkout Session. */
  orderId: string;
  /** Where the payer goes to approve it. */
  approveUrl: string;
}

export interface Capture {
  /** The provider's id for the money itself, kept as each registration's payment reference. */
  captureId: string;
  amountCents: number;
  currency: string;
  /** What the provider kept and what the society received, when it says (PayPal's seller_receivable_breakdown). */
  feeCents?: number | null;
  netCents?: number | null;
  /** What the provider says it has already given back of it, when it is read after a refund. */
  refundedCents?: number;
  /** Those refunds one by one, so a later report of one of them is known and not counted again. */
  refunds?: Array<{ id: string; amountCents: number }>;
}

export type CaptureResult =
  | ({ status: "completed" } & Capture)
  // Taken but not settled yet (an eCheck, a review): the webhook reports the end.
  | { status: "pending" }
  | { status: "failed"; reason: string };

/** Where a checkout stands at the provider, read from the provider itself. */
export type OrderState =
  // Money was taken, or tried: the capture says how it ended.
  | { state: "captured"; result: CaptureResult }
  // The payer approved and nothing has been taken yet.
  | { state: "approved" }
  // Not approved yet; approveUrl is where the payer can still do so ("" when the provider gives none).
  | { state: "open"; approveUrl: string }
  // Voided, expired or unknown to the provider: it can never take money.
  | { state: "gone" };

export type PaymentEvent =
  | ({ kind: "completed"; orderId: string } & Capture)
  | { kind: "failed"; orderId: string }
  // The payer approved the checkout; the money is not taken until it is captured.
  | { kind: "approved"; orderId: string }
  // A capture is waiting on the provider (a review); a later event reports the end.
  | { kind: "pending"; orderId: string }
  // refundedCents is what the provider says is refunded of the capture in all, when it says; when it does not
  // (`cumulative` false) it is this refund alone, and refundId says which refund it is so repeats and sums are exact.
  | {
      kind: "refunded";
      captureId: string;
      refundedCents: number;
      refundId: string;
      refundAmountCents: number;
      /** The refund's currency as the provider names it, lower case; empty when it does not say. */
      currency: string;
      cumulative: boolean;
    }
  // A dispute or chargeback case on a capture. `captureId` is the provider's id for the transaction as the merchant
  // sees it; `invoiceId` is the invoice number the checkout carried (the site's payment id), a second way to find it.
  | {
      kind: "dispute";
      step: "created" | "updated" | "resolved";
      disputeId: string;
      captureId: string;
      invoiceId: string;
      status: string;
      stage: string | null;
      reason: string | null;
      amountCents: number | null;
      currency: string;
      outcome: string | null;
      /** Money the provider says went back to the payer under it, when it says. */
      returnedCents: number | null;
      respondBy: Date | null;
      /** When the provider last changed the case, when it says: an event older than what is on file is late. */
      changedAt: Date | null;
    }
  // The provider reversed a capture: the money left the account.
  | {
      kind: "reversed";
      captureId: string;
      reversalId: string;
      amountCents: number;
      currency: string;
    }
  | { kind: "ignored"; type: string }
  // An event about money whose payload could not be read as documented: kept for an admin, never dropped.
  | { kind: "unreadable"; type: string };

/** One verified webhook delivery: the provider's own id for the event, what it was about, and what the site makes of it. */
export interface WebhookDelivery {
  eventId: string;
  type: string;
  /** The id of the thing the event is about (a capture, a dispute, an order). */
  resourceId: string;
  amountCents: number | null;
  currency: string | null;
  event: PaymentEvent;
}

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  /** The provider's name, as the Pay button and messages say it. */
  readonly label: string;
  createCheckout(request: CheckoutRequest): Promise<Checkout>;
  /** Takes the money for an approved checkout. Safe to repeat: a second call reports the first one's capture. */
  capture(orderId: string): Promise<CaptureResult>;
  /** Asks the provider where a checkout stands. Changes nothing. */
  readOrder(orderId: string): Promise<OrderState>;
  /** The checkout a capture belongs to, or null when the provider does not know the capture. */
  orderOfCapture(captureId: string): Promise<string | null>;
  /**
   * What the provider kept of a capture and what the account received, from its own record of the capture (whatever
   * state it is in, a refunded one included). Null for a capture it does not know; null figures when it reports none.
   */
  feesOfCapture(
    captureId: string,
  ): Promise<{ feeCents: number | null; netCents: number | null } | null>;
  /** Reads one webhook delivery. Throws WebhookRefusedError unless the provider's signature on it holds. */
  readWebhook(request: Request): Promise<WebhookDelivery>;
}

/** The provider did not answer, or answered with something that cannot be acted on. Never carries a secret. */
export class PaymentProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentProviderError";
  }
}

export class WebhookRefusedError extends Error {
  constructor(message = "webhook signature not verified") {
    super(message);
    this.name = "WebhookRefusedError";
  }
}

// Two-decimal currencies only, which is every currency the fees are set in (US dollars).
export const centsToDecimal = (cents: number) => (cents / 100).toFixed(2);

export function decimalToCents(value: unknown): number {
  const n = typeof value === "string" && /^\d+(\.\d{1,2})?$/.test(value) ? Number(value) : NaN;
  return Math.round(n * 100);
}
