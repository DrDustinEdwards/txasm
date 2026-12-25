import { PRIVATE_PAGE_HEADERS } from "@dustinedwards/site-runtime/edge-cache";
import { paymentMailer } from "~/lib/notify.server";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { ButtonLink } from "capsomer/react/link";
import { Form, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/meetings.$slug.register.payment";
import { MessagePage } from "~/components/message-page";
import { requireActor } from "~/lib/auth.server";
import { getDataAccess, orNotFound } from "~/lib/data-access";
import { finishCheckout, paymentProvider, registerPath } from "~/lib/payments/checkout.server";
import { pageTitle } from "~/lib/site-meta";
import { readForm } from "@dustinedwards/site-runtime/body";
import { FORM_LIMIT } from "~/lib/form.server";
import { overLimit, RATES } from "~/lib/rate-limits.server";

// Where the payment provider sends the payer back, approved or canceled. Opening it only shows a page, so a link,
// a prefetch or a crawler cannot spend or cancel anything; the button's POST takes the money for the payer's own
// attempt (anyone else's is a 404), then shows the result on the registration page.
export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Finish Payment"));
}

export const headers = () => ({ ...PRIVATE_PAGE_HEADERS, "X-Robots-Tag": "noindex" });

export async function loader({ request, context, params }: Route.LoaderArgs) {
  await requireActor(request);
  await orNotFound(getDataAccess(context.get(cloudflareContext).env).editions.get(params.slug));
  // Only the payment provider's way back carries a payment: opened without one, there is nothing to finish.
  const query = new URL(request.url).searchParams;
  if (!query.get("payment")) throw redirect(registerPath(params.slug));
  return { canceled: query.has("canceled") };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  await orNotFound(da.editions.get(params.slug));
  // Each press asks PayPal, so presses are counted, apart from the Pay button's. Past the limit nothing is asked: an
  // approved payment is still taken by the webhook or the scheduled check, and the page says it is being processed.
  if (await overLimit(env, `finish:${actor.userId}`, RATES.pay)) {
    return redirect(`${registerPath(params.slug)}?payment=pending`);
  }
  const form = await readForm(request, FORM_LIMIT);
  const outcome = await orNotFound(
    finishCheckout(
      da,
      paymentProvider(env),
      actor,
      new URL(request.url).searchParams.get("payment") ?? "",
      form.get("intent") === "cancel",
      paymentMailer(env),
    ),
  );
  return redirect(`${registerPath(params.slug)}?payment=${outcome}`);
}

export default function FinishPayment({ loaderData, params }: Route.ComponentProps) {
  const submitting = useNavigation().state === "submitting";
  const { canceled } = loaderData;
  return (
    <MessagePage
      title={canceled ? "Payment not finished" : "Finish your payment"}
      text={
        canceled
          ? "You left the payment page before approving. Nothing was charged."
          : "Your payment is approved. Finish it to record your registration as paid."
      }
      action={
        <Form method="post" className="cap-cluster">
          <button
            type="submit"
            name="intent"
            value={canceled ? "cancel" : "finish"}
            className="cap-btn"
            data-variant="primary"
            disabled={submitting}
          >
            {canceled ? "Close this payment" : "Finish payment"}
          </button>
          {canceled ? null : (
            <ButtonLink to={`/meetings/${params.slug}/register`} data-no-prefetch>
              Back to registration
            </ButtonLink>
          )}
        </Form>
      }
    />
  );
}
