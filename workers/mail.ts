import { logEvent } from "@dustinedwards/site-runtime/log";
import { getDataAccess } from "../app/lib/data-access";

/** What the handler needs of a message Cloudflare Email Routing hands the Worker. */
interface IncomingMail {
  readonly to: string;
  forward(inbox: string): Promise<unknown>;
  setReject(reason: string): void;
}

/**
 * Mail that arrives for an address at the site's domain: forwarded to every inbox the admin's list gives that address
 * (Email Forwards, data-access/mail-forwards.ts). Cloudflare forwards one address to one inbox by itself, so the
 * addresses that reach several people (admin, officers) go through here. An address not on the list is refused, which
 * tells the sender. Cloudflare only forwards to an inbox whose owner has verified it, so one that has not fails alone
 * and the rest still get the message; when every inbox fails the error goes back to Cloudflare, and the sender's
 * server tries again. The log names counts, never an address.
 */
export async function handleMail(message: IncomingMail, env: Env): Promise<void> {
  const inboxes = await getDataAccess(env).mailForwards.inboxesFor(message.to);
  if (inboxes.length === 0) {
    message.setReject("No such address here.");
    logEvent("mail_refused", {});
    return;
  }
  const results = await Promise.allSettled(inboxes.map((inbox) => message.forward(inbox)));
  const failed = results.filter((result) => result.status === "rejected");
  logEvent(
    "mail_forwarded",
    { inboxes: inboxes.length, failed: failed.length },
    failed.length > 0 ? { level: "error" } : undefined,
  );
  if (failed.length === inboxes.length)
    throw new Error("Mail could not be forwarded to any inbox.");
}
