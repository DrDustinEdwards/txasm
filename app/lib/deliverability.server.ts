// Mail to an address Cloudflare Email Service refuses. Cloudflare suppresses an address after a hard bounce or a spam
// complaint and then rejects every send to it with E_RECIPIENT_SUPPRESSED (developers.cloudflare.com/email-service/concepts/suppressions/).
// sendDeliverable is the site's send for mail to a person: it skips an address already marked undeliverable (mailing
// another verified address of the same person when there is one) and marks an address Cloudflare refuses, so the
// people list can show who needs a new address. A `.invalid` address (a deleted account's records, the importer's
// account) has no mailbox, so it is never mailed. The sign-in mail does not use it: it goes to the address typed.
// The log names counts, never an address.

import { logEvent } from "@dustinedwards/site-runtime/log";
import { RECIPIENT_SUPPRESSED } from "@dustinedwards/site-runtime/email";
import { getDataAccess } from "./data-access";
import { emailEnabled, sendEmail } from "./email.server";

/** The code of a send that was not made because the address is marked undeliverable. */
const UNDELIVERABLE = "undeliverable";
/** The code of a send that was not made because the address is a placeholder no one reads. */
const NO_MAILBOX = "no_mailbox";
/** The code of a send its caller's `claim` refused: the same mail already went there. */
export const ALREADY_SENT = "already_sent";

type Delivery = Awaited<ReturnType<typeof sendEmail>> & {
  /** The address the mail went to, or the one it was meant for when none was mailed. */
  to: string;
};

/** A send's result as the sent-mail log holds it. */
export const logged = (delivery: Delivery) => ({
  toEmail: delivery.to,
  outcome: delivery.sent
    ? ("sent" as const)
    : delivery.code === "not_configured"
      ? ("not_configured" as const)
      : ("failed" as const),
  detail: delivery.sent ? null : delivery.code,
});

/** `claim` is asked with the address about to be mailed, and refuses the send by answering false. */
export async function sendDeliverable(
  env: Env,
  mail: Omit<Parameters<typeof sendEmail>[1], "to"> & { to: string },
  options?: Parameters<typeof sendEmail>[2],
  claim?: (to: string) => Promise<boolean>,
): Promise<Delivery> {
  // With mail off a send is a quiet no-op: no lookup.
  if (!emailEnabled(env)) return { ...(await sendEmail(env, mail, options)), to: mail.to };
  if (/\.invalid$/i.test(mail.to.trim())) {
    return { sent: false, code: NO_MAILBOX, error: "The address has no mailbox.", to: mail.to };
  }
  const da = getDataAccess(env);
  const to = await da.undeliverable.usable(mail.to);
  if (!to) {
    logEvent("mail_skipped_undeliverable", { count: 1 });
    return {
      sent: false,
      code: UNDELIVERABLE,
      error: "The address is marked undeliverable.",
      to: mail.to,
    };
  }
  if (claim && !(await claim(to))) {
    return { sent: false, code: ALREADY_SENT, error: "This mail already went out.", to };
  }
  const outcome = await sendEmail(env, { ...mail, to }, options);
  if (!outcome.sent && outcome.code === RECIPIENT_SUPPRESSED) {
    // A fault in the mark never hides the send's own result.
    const added = await da.undeliverable.mark(to, "suppressed").catch(() => false);
    logEvent("mail_marked_undeliverable", { count: added ? 1 : 0 }, { level: "warn" });
  }
  return { ...outcome, to };
}
