# Cutover: moving txasm.org from WordPress to this Worker

Until the cutover the site is served at `https://txasm.dustin-edwards.workers.dev` and `txasm.org` is the old
WordPress site. The code already names `https://txasm.org` in canonicals, the sitemap, `robots.txt` and the feeds
(`SITE_ORIGIN`, `app/lib/site-meta.ts`); the workers.dev copy answers `Disallow: /` so it is never indexed as a site of
its own. This lists every place that still names today's address or setup. Do the steps in order; each says where it
lives and how to check it. Production changes (DNS, secrets, dashboard) are made only when Dustin says to.

## Before the switch

1. **Email domain.** Put the `txasm.org` zone on Cloudflare DNS (copy every WordPress record first: MX, SPF, any
   verification TXT, `www`). Onboard the domain for Email Sending (SPF, DKIM and bounce records), so
   `EMAIL_FROM` (`no-reply@txasm.org`, `wrangler.jsonc`) is a verified sender. Check: the dashboard shows the domain
   verified.
2. **Mail switched on, in code.** In `wrangler.jsonc` uncomment `"send_email": [{ "name": "SEND_EMAIL" }]` and set
   `"EMAIL_ENABLED": "true"`. Until both are set, `emailEnabled()` (`app/lib/email.server.ts`) is false: the sign-in page
   hides the email form and says email sign-in is not available yet, and no mail (sign-in link, decision, contact copy,
   security notice) is sent. Check: sign in by email on the new address and receive the mail.
3. **Turnstile.** The widget's hostname list in the Cloudflare dashboard must include `txasm.org`. The server checks the
   token's hostname against `turnstileHostnames`, which defaults to the hostname of `BETTER_AUTH_URL`
   (site-runtime `./sign-in`), so step 4 changes it too. `/contact` and `/login` load React only when
   `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are both set (they are, in production). Check: submit the contact
   form on the new host.
4. **`BETTER_AUTH_URL` (Worker secret, not in the repo).** Set it to `https://txasm.org` with
   `npx wrangler secret put BETTER_AUTH_URL`. It is Better Auth's `baseURL` (`app/lib/auth.server.ts`), the base of every
   sign-in link and security notice, **and the passkey `rpID`** (its hostname). Passkeys made on the workers.dev host do
   not work on `txasm.org`: every holder signs in by email once and registers a passkey again. Say so in the announcement.
5. **Access.** The `txasm-login` Access application and its policy name the workers.dev host (the live redirect goes to
   `.../login/txasm.dustin-edwards.workers.dev`). Add `txasm.org` (`/admin*` and the paths the application covers) to the
   same application so `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` stay valid. If a second application is made instead, both
   secrets change. Check: `/admin` on the new host redirects to the Access login, and the daily `access-drift` run is green.
6. **PayPal.** Change the webhook URL in the PayPal app to `https://txasm.org/api/payments/paypal/webhook`
   (`docs/payments.md`). The return and cancel URLs are built from the request's own origin
   (`app/lib/payments/checkout.server.ts`), so they need no change. The webhook ID changes only if a new webhook is made;
   then set `PAYPAL_WEBHOOK_ID`.

## The switch

7. **DNS and the Worker's address.** Add the custom domain to `wrangler.jsonc`:
   `"routes": [{ "pattern": "txasm.org", "custom_domain": true }]` (and `www.txasm.org`, redirecting to the apex), deploy,
   and let Cloudflare create the DNS record. `app/lib/legacy-redirects.ts` already sends every old WordPress URL to its
   place, so existing links keep working.
8. **`PUBLIC_ORIGIN`** (`wrangler.jsonc` vars): set it to `https://txasm.org`, or delete it (the code falls back to
   `SITE_ORIGIN`). It is where IndexNow, webmention-style links and Carrel's links point.
9. **CI and the drift check.** The live gate in `.github/workflows/ci.yml` and the drift check in
   `.github/workflows/access-drift.yml` read the repository variable `SITE_URL` and fall back to the workers.dev address
   while it is unset. Set it in the same minute as step 7: `gh variable set SITE_URL --body https://txasm.org`. No file
   changes. (The reusable workflows' `with:` cannot read `env`, so the variable is named in each place it is used.)
10. **Carrel.** Carrel's record of this site's base URL (its own configuration, not this repo) must name the new
    address. Check: a Carrel preview link opens on `txasm.org`.

## After the switch

11. **workers.dev.** The workers.dev address keeps answering unless it is turned off, and its pages carry no `noindex`
    (only `robots.txt` blocks it, which does not stop a link-only listing). Once steps 9 and 10 are done, set
    `"workers_dev": false` (and `"preview_urls": false`) in `wrangler.jsonc`, or 301 it to `txasm.org`.
12. **Search engines.** Canonicals, `robots.txt` (the production copy allows everything except the private prefixes and
    names the sitemap), `/sitemap.xml`, `/llms.txt` and the IndexNow key file already use `txasm.org`; `security.txt`'s
    `Canonical:` line follows the request host. Check each with a GET on the new host. In Google Search Console, verify
    the `txasm.org` domain property and submit `https://txasm.org/sitemap.xml`; the old WordPress sitemap URLs
    (`/wp-sitemap.xml`, `/sitemap_index.xml`) should answer a redirect to `/sitemap.xml`.
13. **Last checks (GET only).** `/health` reports the deployed sha; `/`, `/meetings`, `/login`, `/sitemap.xml`,
    `/robots.txt` answer 200 on `txasm.org`; one old WordPress URL answers a redirect to its new page; a document
    `Range` request answers 206.

## What does not change

The D1 database, the R2 buckets, the Durable Objects, the cron triggers, the backups (including the off-account copy, which
is keyed by the site name, not its address) and the secrets other than `BETTER_AUTH_URL`.
