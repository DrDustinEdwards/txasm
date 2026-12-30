// The account page's actions on the addresses of a person's record: add (and mail the link), remove, mark preferred.
// Each answers with a result the page shows in a FormStatus; a refusal is the data layer's own words.
import { logEvent } from "@dustinedwards/site-runtime/log";
import { addressConfirmEmail, emailEnabled, type SiteNames, sendEmail } from "./email.server";
import { getDataAccess, ValidationError } from "./data-access";
import { ADDRESS_TOKEN_WORDS, type Signer } from "./data-access/people-addresses";
import { overLimit, RATES, TOO_MANY } from "./rate-limits.server";
import { siteNames } from "./site-names.server";
import { ADDRESS_CONFIRM_PATH } from "./site-meta";

export interface AddressResult {
  ok: boolean;
  message: string;
}

/** Mails the link; false when email is off or the send failed (a failure is logged, with the link cut out of it). */
async function sendLink(
  env: Env,
  email: string,
  link: string,
  token: string,
  names: SiteNames,
): Promise<boolean> {
  try {
    const outcome = await sendEmail(
      env,
      { to: email, ...addressConfirmEmail(email, link, ADDRESS_TOKEN_WORDS, names) },
      { secrets: [link, token], names },
    );
    return outcome.sent;
  } catch (error) {
    logEvent("address_confirm_send_failed", { error: String(error) }, { level: "error" });
    return false;
  }
}

/** Runs one address intent for the signed-in person; null when the intent is not an address one. */
export async function addressAction(
  env: Env,
  user: Signer,
  form: FormData,
): Promise<{ addressResult: AddressResult } | null> {
  const intent = String(form.get("intent") ?? "");
  const people = getDataAccess(env).people;
  const done = (ok: boolean, message: string) => ({ addressResult: { ok, message } });
  if (!["address-add", "address-remove", "address-prefer"].includes(intent)) return null;
  try {
    if (intent === "address-remove") {
      await people.removeAddress(user, String(form.get("addressId") ?? ""));
      return done(true, "Address removed.");
    }
    if (intent === "address-prefer") {
      await people.setPreferred(user, String(form.get("addressId") ?? ""));
      return done(true, "Preferred address saved.");
    }
    if (await overLimit(env, `address:${user.id}`, RATES.address)) return done(false, TOO_MANY);
    const { token, email } = await people.addAddress(user, String(form.get("email") ?? ""));
    const names = await siteNames(env);
    const url = new URL(ADDRESS_CONFIRM_PATH, env.BETTER_AUTH_URL);
    url.searchParams.set("token", token);
    // The address is stored and waits for its link: with email off the link is never made, and a send that fails is
    // logged here (not in a person's words) and told apart from email being off.
    const sent = await sendLink(env, email, url.href, token, names);
    if (sent) {
      return done(
        true,
        `We sent a link to ${email}. Open it within ${ADDRESS_TOKEN_WORDS}, signed in to this account.`,
      );
    }
    return done(
      true,
      emailEnabled(env)
        ? `${email} is saved, but its link could not be sent. Remove it and add it again to try once more.`
        : `${email} is saved, but email is off. Remove it and add it again once email is on.`,
    );
  } catch (error) {
    if (error instanceof ValidationError) return done(false, error.message);
    throw error;
  }
}
