// What registration needs from a payment provider, and nothing a provider calls it. PayPal is paypal.server.ts; a
// second provider (Stripe) is another file with the same three calls. See docs/payments.md.

export type PaymentProviderId = "paypal" | "stripe";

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
}

export type CaptureResult =
  | ({ status: "completed" } & Capture)
  // Taken but not settled yet (an eCheck, a review): the webhook reports the end.
  | { status: "pending" }
  | { status: "failed"; reason: string };

export type PaymentEvent =
  | ({ kind: "completed"; orderId: string } & Capture)
  | { kind: "failed"; orderId: string }
  | { kind: "refunded"; captureId: string; refundedCents: number }
  | { kind: "ignored"; type: string };

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  /** The provider's name, as the Pay button and messages say it. */
  readonly label: string;
  createCheckout(request: CheckoutRequest): Promise<Checkout>;
  /** Takes the money for an approved checkout. Safe to repeat: a second call reports the first one's capture. */
  capture(orderId: string): Promise<CaptureResult>;
  /** Reads one webhook delivery. Throws WebhookRefusedError unless the provider's signature on it holds. */
  readWebhook(request: Request): Promise<PaymentEvent>;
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
