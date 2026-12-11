// The nightly read of Cloudflare Email Service's suppression list (GET /accounts/{account_id}/email/sending/suppressions,
// developers.cloudflare.com/api/resources/email_sending/subresources/suppressions/). Cloudflare adds an address there
// after a hard bounce or a spam complaint, but publishes no bounce or complaint events for an ordinary recipient (only
// for verified destination addresses: developers.cloudflare.com/email-service/reference/event-subscriptions/), and a
// send reports a suppressed address only on the next try. This reads the list for both reasons and marks each address
// the site holds, so the site stops mailing it before the next mail fails. Clearing a mark lifts the address from the
// list too (liftSuppression), or the next read would mark it again.
//
// Needs CLOUDFLARE_ACCOUNT_ID (a var) and EMAIL_SUPPRESSIONS_TOKEN (a secret: an API token with Email Sending Write,
// which also reads). Without them the job logs that it did nothing, and clearing a mark only clears it here.

import { logEvent } from "@dustinedwards/site-runtime/log";
import { getDataAccess } from "./data-access";
import { ValidationError } from "./data-access/core";
import type { UndeliverableReason } from "~/db/mail-schema";

const REASONS = ["hard_bounce", "complaint"] as const satisfies readonly UndeliverableReason[];
/** Pages read for one reason in one run (1,000 addresses each), so a run stays inside the Worker's subrequest budget. */
const MAX_PAGES = 10;

interface SuppressionPage {
  success?: boolean;
  result?: { id?: unknown; email?: unknown; read_only?: unknown }[];
  result_info?: { next_cursor?: string | null };
}

const suppressionsUrl = (account: string) =>
  `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/email/sending/suppressions`;

export async function syncSuppressions(
  env: Env,
  fetcher: typeof fetch = fetch,
): Promise<{ read: number; marked: number; truncated: boolean } | null> {
  const { CLOUDFLARE_ACCOUNT_ID: account, EMAIL_SUPPRESSIONS_TOKEN: token } = env;
  if (!account || !token) {
    logEvent("suppression_sync_skipped", { reason: "no account id or token" }, { level: "warn" });
    return null;
  }
  const da = getDataAccess(env);
  let read = 0;
  let marked = 0;
  let truncated = false;
  for (const reason of REASONS) {
    let cursor: string | null = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const url = new URL(suppressionsUrl(account));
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
    // A list longer than one run reads is not finished: say so, so the run is not taken for a complete one.
    if (cursor) {
      truncated = true;
      logEvent("suppression_sync_truncated", { reason, pages: MAX_PAGES }, { level: "warn" });
    }
  }
  logEvent("suppression_sync", { read, marked, truncated });
  return { read, marked, truncated };
}

/**
 * Takes an address off Cloudflare's suppression list (DELETE /accounts/{account_id}/email/sending/suppressions/{id}),
 * before its mark is cleared here. An entry Cloudflare marks read_only cannot be removed by the account, so the clear is
 * refused. Without the account id and token there is no list to lift from, and the clear goes ahead here only.
 */
export async function liftSuppression(
  env: Env,
  email: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const { CLOUDFLARE_ACCOUNT_ID: account, EMAIL_SUPPRESSIONS_TOKEN: token } = env;
  if (!account || !token) return;
  const headers = { Authorization: `Bearer ${token}` };
  const url = new URL(suppressionsUrl(account));
  url.searchParams.set("email", email);
  const response = await fetcher(url, { headers });
  if (!response.ok) {
    logEvent("suppression_lift_failed", { status: response.status }, { level: "error" });
    throw new Error(`The suppression list answered ${response.status}.`);
  }
  const entries = ((await response.json()) as SuppressionPage).result ?? [];
  const matching = entries.filter(
    (row) => typeof row.email === "string" && row.email.toLowerCase() === email.toLowerCase(),
  );
  if (matching.some((row) => row.read_only === true)) {
    throw new ValidationError(
      "Cloudflare keeps this address blocked and only its support can lift it, so the bounce stays.",
    );
  }
  for (const row of matching) {
    if (typeof row.id !== "string") continue;
    const removed = await fetcher(`${suppressionsUrl(account)}/${encodeURIComponent(row.id)}`, {
      method: "DELETE",
      headers,
    });
    if (!removed.ok) {
      logEvent("suppression_lift_failed", { status: removed.status }, { level: "error" });
      throw new Error(`The suppression list answered ${removed.status}.`);
    }
  }
  logEvent("suppression_lifted", { entries: matching.length });
}
