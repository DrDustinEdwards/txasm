import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/api.payments.$provider.webhook";
import { getPaymentEvents } from "~/lib/data-access";
import { handlePaymentWebhook, paymentProvider } from "~/lib/payments/checkout.server";

// The payment provider's webhook (docs/payments.md). Public and without a session: the provider's signature on the
// delivery is checked before anything is read from it.
export function action({ request, context, params }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext);
  return handlePaymentWebhook(
    getPaymentEvents(env),
    paymentProvider(env),
    params.provider,
    request,
  );
}
