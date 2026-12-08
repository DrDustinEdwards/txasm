import { redirect } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/meetings.$slug.register.payment";
import { requireActor } from "~/lib/auth.server";
import { getDataAccess, orNotFound } from "~/lib/data-access";
import { finishCheckout, paymentProvider, registerPath } from "~/lib/payments/checkout.server";

// Where the payment provider sends the payer back, approved or cancelled. It takes the money for the payer's own
// attempt (anyone else's is a 404), then shows the result on the registration page.
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  await orNotFound(da.editions.get(params.slug));
  const query = new URL(request.url).searchParams;
  const outcome = await orNotFound(
    finishCheckout(
      da,
      paymentProvider(env),
      actor,
      query.get("payment") ?? "",
      query.has("cancelled"),
    ),
  );
  return redirect(`${registerPath(params.slug)}?payment=${outcome}`);
}
