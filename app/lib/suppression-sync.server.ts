// The nightly read of Cloudflare Email Service's suppression list (GET /accounts/{account_id}/email/sending/suppressions,
// developers.cloudflare.com/api/resources/email_sending/subresources/suppressions/). Cloudflare adds an address there
// after a hard bounce or a spam complaint, but publishes no bounce or complaint events for an ordinary recipient (only
// for verified destination addresses: developers.cloudflare.com/email-service/reference/event-subscriptions/), and a
// send reports a suppressed address only on the next try. This reads the list for both reasons and marks each address
// the site holds, so the people list shows who needs a new address before the next mail fails.
//
// Needs CLOUDFLARE_ACCOUNT_ID (a var) and EMAIL_SUPPRESSIONS_TOKEN (a secret: an API token with Email Sending Read).
// Without them the job logs that it did nothing.

import { logEvent } from "@dustinedwards/site-runtime/log";
import { getDataAccess } from "./data-access";
import type { UndeliverableReason } from "~/db/mail-schema";

const REASONS = ["hard_bounce", "complaint"] as const satisfies readonly UndeliverableReason[];
/** Pages read for one reason in one run (1,000 addresses each), so a run stays inside the Worker's subrequest budget. */
const MAX_PAGES = 10;

interface SuppressionPage {
  success?: boolean;
  result?: { email?: unknown }[];
  result_info?: { next_cursor?: string | null };
}

export async function syncSuppressions(
  env: Env,
  fetcher: typeof fetch = fetch,
): Promise<{ read: number; marked: number } | null> {
  const { CLOUDFLARE_ACCOUNT_ID: account, EMAIL_SUPPRESSIONS_TOKEN: token } = env;
  if (!account || !token) {
    logEvent("suppression_sync_skipped", { reason: "no account id or token" }, { level: "warn" });
    return null;
  }
  const da = getDataAccess(env);
  let read = 0;
  let marked = 0;
  for (const reason of REASONS) {
    let cursor: string | null = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const url = new URL(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/email/sending/suppressions`,
      );
      url.searchParams.set("reason", reason);
      url.searchParams.set("per_page", "1000");
      if (cursor) url.searchParams.set("cursor", cursor);
      const response = await fetcher(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) {
        logEvent("suppression_sync_failed", { status: response.status }, { level: "error" });
        throw new Error(`The suppression list answered ${response.status}.`);
      }
      const body = (await response.json()) as SuppressionPage;
      const entries = (body.result ?? []).flatMap((row) =>
        typeof row.email === "string" ? [{ email: row.email, reason }] : [],
      );
      read += entries.length;
      marked += await da.undeliverable.markKnown(entries);
      cursor = body.result_info?.next_cursor ?? null;
      if (!cursor) break;
    }
  }
  logEvent("suppression_sync", { read, marked });
  return { read, marked };
}
