import { PRIVATE_PAGE_HEADERS } from "@dustinedwards/site-runtime/edge-cache";
import { ButtonLink } from "capsomer/react/link";
import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { data, redirect } from "react-router";
import type { Route } from "./+types/account.address";
import { ConfirmLinkForm, MessagePage } from "~/components/message-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireUser } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import type { ConfirmResult } from "~/lib/data-access/people-addresses";

// Where the link mailed to an address added on /account opens. Like the email change's page (account.email.tsx), the
// GET only shows a button, so a mail scanner that opens every link confirms nothing; the button's POST confirms, and
// only when this browser is signed in as the person the address is on.

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Confirm address"));
}

// The page's URL holds the token: a private page (no Web Analytics beacon), never indexed.
export const headers = () => ({ ...PRIVATE_PAGE_HEADERS, "X-Robots-Tag": "noindex" });

const tokenOf = (request: Request) => new URL(request.url).searchParams.get("token") ?? "";

export async function loader({ request }: Route.LoaderArgs) {
  // Signed out, the person signs in and comes back to the same link.
  await requireUser(request).catch(() => {
    const next = new URL(request.url);
    throw redirect(`${SIGN_IN_PATH}?next=${encodeURIComponent(next.pathname + next.search)}`);
  });
  return { token: tokenOf(request) };
}

export async function action({ request, context }: Route.ActionArgs) {
  const user = await requireUser(request);
  const { env } = context.get(cloudflareContext);
  const token = tokenOf(request);
  const result: ConfirmResult = token
    ? await getDataAccess(env).people.confirmAddress(user, token)
    : "invalid";
  return data({ result });
}

const WORDS: Record<Exclude<ConfirmResult, "confirmed">, { title: string; text: string }> = {
  invalid: {
    title: "This link no longer works",
    text: "It was used already, or it was changed when it was copied. Add the address again from your account page.",
  },
  expired: {
    title: "This link has expired",
    text: "Add the address again from your account page and we will send a new link.",
  },
  "other-account": {
    title: "This link is for another account",
    text: "Sign in with the account that added the address, then open the link again.",
  },
};

export default function ConfirmAddress({ loaderData, actionData }: Route.ComponentProps) {
  const result = actionData?.result;
  const toAccount = (
    <ButtonLink to="/account" variant="primary">
      Go to your account
    </ButtonLink>
  );
  if (result === "confirmed") {
    return (
      <MessagePage
        title="Address confirmed"
        text="The address is on your record."
        action={toAccount}
      />
    );
  }
  if (result) return <MessagePage {...WORDS[result]} action={toAccount} />;
  if (!loaderData.token) return <MessagePage {...WORDS.invalid} action={toAccount} />;
  return <ConfirmLinkForm title="Confirm this address" button="Confirm" limited={false} />;
}
