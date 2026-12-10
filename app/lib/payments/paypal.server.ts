// PayPal over its REST API with fetch: Orders v2 (create with intent CAPTURE, then capture), the OAuth
// client-credentials token, and the verify-webhook-signature call. Field names follow PayPal's published OpenAPI
// (Orders 2.36, Webhooks v1), read December 2026. No SDK and no browser script: the payer is redirected to PayPal.
import { readText } from "@dustinedwards/site-runtime/body";
import {
  type CaptureResult,
  centsToDecimal,
  type CheckoutRequest,
  decimalToCents,
  type OrderState,
  type PaymentEvent,
  type PaymentProvider,
  PaymentProviderError,
  WebhookRefusedError,
} from "./provider";

export interface PayPalConfig {
  clientId: string;
  clientSecret: string;
  webhookId: string;
  live: boolean;
}

type Fetch = typeof fetch;
type Json = Record<string, unknown>;

const WEBHOOK_LIMIT = 256 * 1024;
/** Longest the site waits for PayPal on any one request; a Worker request is not left hanging on a slow provider. */
const PAYPAL_TIMEOUT_MS = 10_000;
const obj = (value: unknown): Json =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(obj) : []);
const str = (value: unknown) => (typeof value === "string" ? value : "");

// One token per client per isolate, reused until shortly before PayPal says it ends.
const tokens = new Map<string, { token: string; until: number }>();

export function createPayPal(config: PayPalConfig, fetcher: Fetch = fetch): PaymentProvider {
  const base = config.live ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";

  // One PayPal request, bounded in time, whose answer is read in full. A network failure, a timeout (also while the
  // body is read) and an unreadable body all become PaymentProviderError, so callers treat them as "unknown", never
  // as a refusal. A non-JSON body gives null body; the caller decides whether that matters.
  async function send(url: string, init: RequestInit) {
    try {
      const response = await fetcher(url, {
        ...init,
        signal: AbortSignal.timeout(PAYPAL_TIMEOUT_MS),
      });
      const text = await response.text();
      let body: Json = {};
      let parsed = false;
      try {
        body = obj(JSON.parse(text));
        parsed = true;
      } catch {
        // Not JSON (an HTML error page, an empty body).
      }
      return { status: response.status, ok: response.ok, body, parsed };
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      throw new PaymentProviderError(
        timedOut ? "PayPal did not answer in time" : "PayPal could not be reached",
      );
    }
  }

  async function token(): Promise<string> {
    const key = `${base}|${config.clientId}`;
    const held = tokens.get(key);
    if (held && held.until > Date.now()) return held.token;
    const response = await send(`${base}/v1/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${config.clientId}:${config.clientSecret}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });
    const body = response.body;
    const value = str(body.access_token);
    if (!response.ok || !value) {
      throw new PaymentProviderError(`PayPal token request failed (${response.status})`);
    }
    const seconds = typeof body.expires_in === "number" ? body.expires_in : 0;
    tokens.set(key, { token: value, until: Date.now() + Math.max(0, seconds - 60) * 1000 });
    return value;
  }

  async function call(
    method: "GET" | "POST",
    path: string,
    options: { body?: string; requestId?: string } = {},
  ) {
    const once = async () =>
      send(`${base}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${await token()}`,
          "Content-Type": "application/json",
          ...(options.requestId ? { "PayPal-Request-Id": options.requestId } : {}),
        },
        body: options.body,
      });
    let response = await once();
    if (response.status === 401) {
      // The held token was ended early at PayPal: ask for a new one, once.
      tokens.delete(`${base}|${config.clientId}`);
      response = await once();
    }
    // A success whose body cannot be read leaves the outcome unknown (the money may have moved), so it is an error.
    if (response.ok && !response.parsed)
      throw new PaymentProviderError("PayPal answered with an unreadable body");
    return { status: response.status, ok: response.ok, body: response.body };
  }

  const issues = (body: Json) => list(body.details).map((detail) => str(detail.issue));

  // An order's first capture, as PayPal reports it on the capture call and on a later read of the order.
  function captureOf(order: Json): CaptureResult {
    const capture = list(obj(list(order.purchase_units)[0]?.payments).captures)[0];
    const status = str(capture?.status);
    if (!capture || !status) return { status: "failed", reason: "no capture" };
    if (status === "PENDING") return { status: "pending" };
    // A capture refunded in part since was still taken; the refund is its own record.
    if (status !== "COMPLETED" && status !== "PARTIALLY_REFUNDED")
      return { status: "failed", reason: status.toLowerCase() };
    return { status: "completed", ...taken(capture) };
  }

  // The id, amount and currency of a completed capture. One that cannot be read is an error, never a guess: the money
  // moved, so the caller keeps the attempt open and asks again.
  function taken(capture: Json) {
    const amount = obj(capture.amount);
    const read = {
      captureId: str(capture.id),
      amountCents: decimalToCents(amount.value),
      currency: str(amount.currency_code).toLowerCase(),
    };
    if (!read.captureId || !Number.isFinite(read.amountCents) || !read.currency)
      throw new PaymentProviderError("PayPal reported a capture that cannot be read");
    return read;
  }

  // Where the payer approves an order. With a payment source PayPal names the link payer-action; without one, approve.
  function approveLink(order: Json) {
    const links = list(order.links);
    const link =
      links.find((entry) => entry.rel === "payer-action") ??
      links.find((entry) => entry.rel === "approve");
    const href = str(link?.href);
    return href.startsWith("https://") ? href : "";
  }

  return {
    id: "paypal",
    label: "PayPal",

    async createCheckout(request: CheckoutRequest) {
      const { status, ok, body } = await call("POST", "/v2/checkout/orders", {
        requestId: request.reference,
        body: JSON.stringify({
          intent: "CAPTURE",
          purchase_units: [
            {
              reference_id: request.reference,
              custom_id: request.reference,
              // Shown to the payer and in PayPal's reports, and PayPal refuses a second order with the same number.
              invoice_id: request.reference,
              description: request.description.slice(0, 127),
              amount: {
                currency_code: request.currency.toUpperCase(),
                value: centsToDecimal(request.amountCents),
              },
            },
          ],
          payment_source: {
            paypal: {
              experience_context: {
                user_action: "PAY_NOW",
                shipping_preference: "NO_SHIPPING",
                // No eCheck or other payment that clears days later: the money is taken at once or not at all.
                payment_method_preference: "IMMEDIATE_PAYMENT_REQUIRED",
                return_url: request.returnUrl,
                cancel_url: request.cancelUrl,
              },
            },
          },
        }),
      });
      const orderId = str(body.id);
      const approveUrl = approveLink(body);
      if (!ok || !orderId || !approveUrl) {
        throw new PaymentProviderError(
          `PayPal create order failed (${status} ${issues(body).join(" ")})`,
        );
      }
      return { orderId, approveUrl };
    },

    async capture(orderId: string) {
      const path = `/v2/checkout/orders/${encodeURIComponent(orderId)}`;
      const { status, ok, body } = await call("POST", `${path}/capture`, {
        requestId: `capture-${orderId}`,
        body: "{}",
      });
      if (ok) return captureOf(body);
      const found = issues(body);
      if (found.includes("ORDER_ALREADY_CAPTURED")) {
        const order = await call("GET", path);
        if (order.ok) return captureOf(order.body);
      }
      // 422 is PayPal's refusal of this order (not approved, the card or balance declined); anything else is a fault.
      if (status === 422)
        return { status: "failed", reason: found.join(" ").toLowerCase() || "refused" };
      throw new PaymentProviderError(`PayPal capture failed (${status} ${found.join(" ")})`);
    },

    async readOrder(orderId: string): Promise<OrderState> {
      const { status, ok, body } = await call(
        "GET",
        `/v2/checkout/orders/${encodeURIComponent(orderId)}`,
      );
      if (status === 404) return { state: "gone" };
      if (!ok) throw new PaymentProviderError(`PayPal read order failed (${status})`);
      const captures = list(obj(list(body.purchase_units)[0]?.payments).captures);
      if (captures.length > 0) return { state: "captured", result: captureOf(body) };
      const state = str(body.status);
      if (state === "APPROVED") return { state: "approved" };
      if (state === "VOIDED") return { state: "gone" };
      // COMPLETED always carries its capture; one without is not acted on.
      if (state === "COMPLETED") throw new PaymentProviderError("PayPal order has no capture");
      return { state: "open", approveUrl: approveLink(body) };
    },

    async orderOfCapture(captureId: string) {
      const { status, ok, body } = await call(
        "GET",
        `/v2/payments/captures/${encodeURIComponent(captureId)}`,
      );
      if (status === 404) return null;
      if (!ok) throw new PaymentProviderError(`PayPal read capture failed (${status})`);
      return str(obj(obj(body.supplementary_data).related_ids).order_id) || null;
    },

    async readWebhook(request: Request): Promise<PaymentEvent> {
      const raw = await readText(request, WEBHOOK_LIMIT);
      let event: Json;
      try {
        event = obj(JSON.parse(raw));
      } catch {
        throw new WebhookRefusedError("webhook body is not JSON");
      }
      const header = (name: string) => request.headers.get(name) ?? "";
      const fields = {
        auth_algo: header("paypal-auth-algo"),
        cert_url: header("paypal-cert-url"),
        transmission_id: header("paypal-transmission-id"),
        transmission_sig: header("paypal-transmission-sig"),
        transmission_time: header("paypal-transmission-time"),
        webhook_id: config.webhookId,
      };
      if (!raw.trimStart().startsWith("{") || Object.values(fields).some((value) => !value)) {
        throw new WebhookRefusedError();
      }
      // The event goes back byte for byte: PayPal signed the bytes it sent, and a re-serialized copy can differ.
      const verify = await call("POST", "/v1/notifications/verify-webhook-signature", {
        body: `${JSON.stringify(fields).slice(0, -1)},"webhook_event":${raw}}`,
      });
      if (!verify.ok && verify.status >= 500) {
        throw new PaymentProviderError(`PayPal webhook verification failed (${verify.status})`);
      }
      if (verify.body.verification_status !== "SUCCESS") throw new WebhookRefusedError();

      const type = str(event.event_type);
      const resource = obj(event.resource);
      const orderId = str(obj(obj(resource.supplementary_data).related_ids).order_id);
      if (type === "PAYMENT.CAPTURE.COMPLETED" && orderId) {
        return { kind: "completed", orderId, ...taken(resource) };
      }
      if (type === "PAYMENT.CAPTURE.PENDING" && orderId) return { kind: "pending", orderId };
      // The resource of an order event is the order itself.
      if (type === "CHECKOUT.ORDER.APPROVED" && str(resource.id)) {
        return { kind: "approved", orderId: str(resource.id) };
      }
      if ((type === "PAYMENT.CAPTURE.DENIED" || type === "PAYMENT.CAPTURE.DECLINED") && orderId) {
        return { kind: "failed", orderId };
      }
      if (type === "PAYMENT.CAPTURE.REFUNDED" || type === "PAYMENT.CAPTURE.REVERSED") {
        // The resource is the refund; its "up" link is the capture it came out of.
        const up = str(list(resource.links).find((link) => link.rel === "up")?.href);
        const captureId = up.split("/").pop() ?? "";
        const total = obj(obj(resource.seller_payable_breakdown).total_refunded_amount).value;
        const refundAmountCents = decimalToCents(obj(resource.amount).value);
        const refundedCents = total === undefined ? refundAmountCents : decimalToCents(total);
        if (captureId && Number.isFinite(refundedCents)) {
          return {
            kind: "refunded",
            captureId,
            refundedCents,
            refundId: str(resource.id),
            refundAmountCents: Number.isFinite(refundAmountCents)
              ? refundAmountCents
              : refundedCents,
            cumulative: total !== undefined,
          };
        }
      }
      return { kind: "ignored", type };
    },
  };
}
