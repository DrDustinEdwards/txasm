// What the registration page says when the payer comes back from the payment provider, one line for each way a payment can end.
import type { PaymentOutcome } from "./checkout.server";

export const PAYMENT_NOTICES: Record<PaymentOutcome, { tone: "info" | "warn"; text: string }> = {
  paid: { tone: "info", text: "Payment received. Thank you." },
  pending: {
    tone: "info",
    text: "Your payment is being processed. This page will show it as paid once it clears.",
  },
  failed: { tone: "warn", text: "The payment did not go through. Nothing was charged." },
  stale: {
    tone: "warn",
    text: "Your registrations changed after that payment was started, so nothing was charged. Pay again for the current total.",
  },
  canceled: { tone: "info", text: "Payment canceled. Nothing was charged." },
  review: {
    tone: "warn",
    text: "Your payment was received, but its amount is not the one owed. An organizer will check it and write to you. Please do not pay again.",
  },
};
