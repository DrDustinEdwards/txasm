import { PRIVATE_PAGE_HEADERS } from "@dustinedwards/site-runtime/edge-cache";
import { ButtonLink } from "capsomer/react/link";
import {
  confirmEmailLink,
  emailLinkResult,
  type EmailLinkProblem,
} from "@dustinedwards/site-runtime/sign-in";
import { signalCurrentUserDetails } from "@dustinedwards/site-runtime/sign-in-client";
import { useEffect } from "react";
import { data } from "react-router";
import type { Route } from "./+types/account.email";
import { ConfirmLinkForm, MessagePage } from "~/components/message-page";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getAuth, getSessionUser } from "~/lib/auth.server";
import { useSiteLabels } from "~/lib/use-site-labels";
import { EMAIL_CHANGE_EXPIRES_IN_WORDS } from "~/lib/vocab";

// Where both links of an email change open (app/lib/auth.server.ts, site-runtime emailConfirmURL): the one
// to the current address, which approves the change and mails the new one, and the one to the new address,
// which makes it. The GET only shows a button, so a mail scanner that opens every link confirms nothing;
// the button's POST is site-runtime's confirmEmailLink, which runs Better Auth's /verify-email through its
// handler, limiter and all, and comes back here with ?done= or ?error= (emailLinkResult).

// Part of the account app, which hydrates: the browser tells the password manager the new address.
export const handle = { hydrate: true };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Email Change"));
}

// The page's URL holds the token: a private page (no Web Analytics beacon, site-runtime PRIVATE_PAGE_HEADERS), never indexed.
export const headers = () => ({ ...PRIVATE_PAGE_HEADERS, "X-Robots-Tag": "noindex" });

export async function loader({ request }: Route.LoaderArgs) {
  const result = emailLinkResult(request.url);
  // After the change is made, the account's id and the address the password manager should show for its passkeys.
  const user = result.done === "changed" ? await getSessionUser(request) : null;
  return { ...result, userId: user?.id ?? null, email: user?.email ?? null };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext);
  const response = await confirmEmailLink(await getAuth(env), request);
  // Better Auth's redirect back here (done or error), or its per-IP limit.
  if (response.status !== 429) return response;
  return data({ limited: true }, { status: 429 });
}

const problemWords = (site: string): Record<EmailLinkProblem, { title: string; text: string }> => ({
  expired: {
    title: "This link has expired",
    text: `An email change link works for ${EMAIL_CHANGE_EXPIRES_IN_WORDS}. Sign in and ask for the change again from your account page.`,
  },
  done: {
    title: "This change was already made",
    text: "Your account already uses the new address. Sign in with it.",
  },
  "other-account": {
    title: "This link is for another account",
    text: `This browser is signed in to a different ${site} account. Sign out, then open the link again.`,
  },
  invalid: {
    title: "This link no longer works",
    text: "It was used already, or it was changed when it was copied. Ask for the change again from your account page.",
  },
  missing: {
    title: "This link is not complete",
    text: "It may have been cut short when it was copied. Open it straight from the email, or ask for the change again from your account page.",
  },
  failed: {
    title: "That change did not finish",
    text: "Something went wrong on our side. Ask for the change again from your account page.",
  },
});

export default function EmailChangeConfirm({ loaderData, actionData }: Route.ComponentProps) {
  const { done, problem, userId, email } = loaderData;
  const labels = useSiteLabels();

  // The change is made: the password manager shows the new address on this account's passkeys.
  useEffect(() => {
    if (email) void signalCurrentUserDetails({ user: userId, name: email });
  }, [userId, email]);

  if (done) {
    return (
      <MessagePage
        title={done === "approved" ? "Change approved" : "Your email address changed"}
        text={
          done === "approved"
            ? "Now open the email we sent to the new address and confirm it there. The change is made when you do."
            : "Sign-in links now go to the new address, and your other devices were signed out. A notice went to both addresses."
        }
        action={
          <ButtonLink to="/account" variant="primary">
            Go to your account
          </ButtonLink>
        }
      />
    );
  }

  if (problem) {
    const words = problemWords(labels.short)[problem];
    return (
      <MessagePage
        title={words.title}
        text={words.text}
        action={
          <ButtonLink to="/account" variant="primary">
            Go to your account
          </ButtonLink>
        }
      />
    );
  }

  return (
    <ConfirmLinkForm
      title="Confirm the email change"
      button="Confirm"
      limited={Boolean(actionData?.limited)}
    />
  );
}
