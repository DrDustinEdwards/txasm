// The account page's actions on the addresses of a person's record: add (and mail the link), remove, mark preferred.
// Each answers with a result the page shows in a FormStatus; a refusal is the data layer's own words.
import { addressConfirmEmail, sendEmail } from "./email.server";
import { getDataAccess, ValidationError } from "./data-access";
import { ADDRESS_TOKEN_WORDS, type Signer } from "./data-access/people-addresses";
import { overLimit, RATES, TOO_MANY } from "./rate-limits.server";
import { siteNames } from "./site-names.server";
import { ADDRESS_CONFIRM_PATH } from "./site-meta";

export interface AddressResult {
  ok: boolean;
  message: string;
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
    // Dormant until cutover (email.server.ts): the address is stored and waits, the link is made when mail is on.
    const sent = await sendEmail(
      env,
      { to: email, ...addressConfirmEmail(email, url.href, ADDRESS_TOKEN_WORDS, names) },
      { secrets: [url.href, token], names },
    ).catch(() => ({ sent: false as const }));
    return done(
      true,
      sent.sent
        ? `We sent a link to ${email}. Open it within ${ADDRESS_TOKEN_WORDS}, signed in to this account.`
        : `${email} is saved and waits for its link. Email goes live at cutover.`,
    );
  } catch (error) {
    if (error instanceof ValidationError) return done(false, error.message);
    throw error;
  }
}
