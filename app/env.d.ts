// Secrets and vars are set with `wrangler secret`, not in wrangler.jsonc, so they are not generated into
// worker-configuration.d.ts. The ones every site reads through site-runtime (maintenance, the admin roster and Access,
// the admin idle secret, the operator token, Carrel's key, the Anthropic key, Turnstile) are its SiteSecrets; txasm's
// own are below. Declared on both the global Env (what loaders, actions, and the data/auth functions take) and
// Cloudflare.Env (what `cloudflare:workers` exports as `env`), so the ambient env the auth helpers read stays
// assignable to the Env those functions expect.
// Resend and Cloudflare Email Service vars are deferred and intentionally absent.
type SiteSecrets = import("@dustinedwards/site-runtime/worker").SiteSecrets;

interface TxasmSecrets extends SiteSecrets {
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  // Online payment (app/lib/payments). All optional: without the three PayPal values the site takes no payments.
  PAYPAL_CLIENT_ID?: string;
  PAYPAL_CLIENT_SECRET?: string;
  PAYPAL_WEBHOOK_ID?: string;
  /** "live" for real money; anything else, or unset, is PayPal's sandbox. */
  PAYPAL_ENV?: string;
  // Cloudflare's email suppression list: the weekly read and Clear Bounce's delete (app/lib/suppression-sync.server.ts,
  // docs/mail.md). Both optional: without them the job logs that it did nothing.
  CLOUDFLARE_ACCOUNT_ID?: string;
  /** An API token with Email Sending Write (the read needs Read, Clear Bounce's delete needs Write), and nothing else. */
  EMAIL_SUPPRESSIONS_TOKEN?: string;
  /** The admin API's bearer (app/lib/admin-api.server.ts), the same value as the txasm-admin-mcp Worker's. Its own secret,
   * never OPERATOR_TOKEN. Unset or under 32 characters closes /api/admin. */
  ADMIN_OPERATOR_TOKEN?: string;
}

interface Env extends TxasmSecrets {}

declare namespace Cloudflare {
  interface Env extends TxasmSecrets {}
}

declare module "virtual:islands" {
  export const SITE_SCRIPT: Readonly<{
    src: string;
    integrity?: string;
    crossOrigin?: "anonymous";
  }>;
}
