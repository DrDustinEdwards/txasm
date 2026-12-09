import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { notifyPayment } from "~/lib/notify.server";
import type { Route } from "./+types/api.payments.$provider.webhook";
import { getPaymentEvents } from "~/lib/data-access";
import { ipKey } from "@dustinedwards/site-runtime/rate-limit";
import { overLimit, RATES } from "~/lib/rate-limits.server";
import { handlePaymentWebhook, paymentProvider } from "~/lib/payments/checkout.server";

// The payment provider's webhook (docs/payments.md). Public and without a session: the provider's signature on the
// delivery is checked before anything is read from it.
export function loader() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext);
  // A generous cap per address, so junk posted here cannot cost a verification call at PayPal each time.
  if (await overLimit(env, ipKey("webhook", request).key, RATES.webhook)) {
    return new Response("Too many requests", { status: 429, headers: { "Retry-After": "60" } });
  }
  return handlePaymentWebhook(
    getPaymentEvents(env),
    paymentProvider(env),
    params.provider,
    request,
    (paymentId) => notifyPayment(env, paymentId),
  );
}
