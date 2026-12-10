// The Test Payment: a payment provider that never leaves the Worker (docs/test-meeting.md). It makes no network call and
// moves no money; a test meeting uses it for every fee not marked Real Payment, so each part of registration and
// payment can be tried. It is chosen on the server from the meeting and its fees (PaymentChannel in
// data-access/payments.ts), and its rows are marked `pretend`, so they are never taken for money.
import { TEST_PAYMENT_LABEL } from "../test-meeting-access";
import {
  type CaptureResult,
  type Checkout,
  type CheckoutRequest,
  type OrderState,
  type PaymentProvider,
  PaymentProviderError,
  WebhookRefusedError,
} from "./provider";

const ORDER = "test_order";
const CAPTURE = "test_capture";

// The order carries what a capture needs (the amount and currency the checkout was for), so this provider holds no state:
// test_order_<payment id>_<cents>_<currency>.
function readOrderId(orderId: string): {
  reference: string;
  amountCents: number;
  currency: string;
} {
  const m = new RegExp(`^${ORDER}_(.+)_(\\d+)_([a-z]{3})$`).exec(orderId);
  if (!m) throw new PaymentProviderError("This is not a Test Payment order.");
  return { reference: m[1], amountCents: Number(m[2]), currency: m[3] };
}

export function createTestPayment(): PaymentProvider {
  return {
    id: "test",
    label: TEST_PAYMENT_LABEL,
    async createCheckout(request: CheckoutRequest): Promise<Checkout> {
      return {
        orderId: `${ORDER}_${request.reference}_${request.amountCents}_${request.currency.toLowerCase()}`,
        // The payer's "approval" is the return page itself, whose Finish Payment button captures.
        approveUrl: request.returnUrl,
      };
    },
    async capture(orderId: string): Promise<CaptureResult> {
      const order = readOrderId(orderId);
      return {
        status: "completed",
        // The same order always gives the same capture, so a repeat is the same money, as at a real provider.
        captureId: `${CAPTURE}_${order.reference}`,
        amountCents: order.amountCents,
        currency: order.currency,
        feeCents: 0,
        netCents: order.amountCents,
      };
    },
    // A Test Payment is never approved anywhere else, so an open one stays open until its payer finishes or closes it.
    async readOrder(): Promise<OrderState> {
      return { state: "open", approveUrl: "" };
    },
    // A capture's order is known only to this site's own rows, which the callers read first.
    async orderOfCapture(): Promise<string | null> {
      return null;
    },
    async feesOfCapture() {
      return { feeCents: 0, netCents: null };
    },
    // Nothing outside the site speaks for a Test Payment: a delivery to it is never accepted.
    async readWebhook(): Promise<never> {
      throw new WebhookRefusedError("the Test Payment takes no webhook");
    },
  };
}
