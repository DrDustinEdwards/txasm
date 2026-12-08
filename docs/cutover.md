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

## Version affinity and the gradual rollout (after step 11)

`.github/workflows/ci.yml` deploys at once (`gradual-percent: 0`) because, at a 10% split, a page one version served can
ask the other for a hashed stylesheet or script and get a 404. Version affinity (every request with the same key reaches
the same version) is the fix, and it needs a Transform Rule on the zone, which does not run on `*.workers.dev`
(Cloudflare Docs, "Version affinity" and "Gradual rollouts" under Static assets). After the zone is on Cloudflare and the
Worker is on `txasm.org` (step 7):

1. Rules, Transform Rules, Modify Request Header, Create rule on the `txasm.org` zone. Name: `Worker version key`. When
   incoming requests match: Hostname equals `txasm.org` or equals `www.txasm.org` (every hostname that serves the site, and
   `workers_dev` is off after step 11 so no other one does). Then: Set dynamic, header name `Cloudflare-Workers-Version-Key`,
   value `ip.src` (Cloudflare's simplest anonymous-visitor key: people behind one NAT share a version, and a person who
   changes network may move; affinity also ends while a deployment changes).
2. Check with `curl -s -o /dev/null -D - https://txasm.org/ | head`: a request carrying its own
   `-H 'Cloudflare-Workers-Version-Key: test'` reaches the same version twice (compare `/health`'s version across ten
   requests during a rollout, or the `CF_VERSION_METADATA` id it reports).
3. In `.github/workflows/ci.yml` set `gradual-percent: 10` and add `gradual-minutes: 10` under it (the comment above the
   line says the same). Affinity lowers skew and does not remove it while a rollout is spreading, so `keep-assets` stays.
4. Watch the first gradual deploy: the live gate reads the new version's errors, and a rise in 404s on `/assets/*` is the
   sign to roll back (`wrangler versions deploy <previous>@100%`).

## What does not change

The D1 database, the R2 buckets, the Durable Objects, the cron triggers, the backups (including the off-account copy, which
is keyed by the site name, not its address) and the secrets other than `BETTER_AUTH_URL`.

## One-off data fixes (Dustin runs these, once, in this order)

Three reviewed scripts in `scripts/` fix data the older code wrote. None is a migration (devkit-migrations refuses a
migration that updates rows), none runs by itself, and a merge never runs them. Run them on the live database only when
Dustin says to, with `wrangler d1 execute txasm --remote --file scripts/<name>.sql`; try each first with `--local` against
a restored copy.

**Before any of them.** Take a `d1-dump` backup (the repo's rule: back up D1 only with d1-dump) and note its name. Tell the
organizers not to save any meeting date, deadline, early price or program time until step 1 has run: a time saved after
the Central-time deploy is already correct and the script must leave it alone (it does, by the row's `updated_at`, and lists
it, but a person then has to read each listed row).

1. **`fix-times-to-central-2026-12-08.sql`.** Times were typed and stored as UTC before the Central-time change (merged
   2026-12-08 10:04 UTC, `1796724240000` ms) and are read as Central now, so each one shows 5 or 6 hours early until moved.
   Check before: `SELECT count(*) FROM edition WHERE updated_at > 1796724240000;` and the same for `program_session` and
   `program_item` (`registration_category` has no `updated_at`; use `created_at`). Each count is a row the script will skip, not
   move. Run it. Checks after:
   - `SELECT tbl, count(*) FROM time_fix_2026_12_08 GROUP BY tbl;` is what moved (one row per moved value).
   - `SELECT * FROM time_fix_2026_12_08_skipped;` is what it skipped. Open each row in the admin screen: a time that still
     reads as the old UTC value is retyped as the Central time meant; one that already reads right was saved after the
     deploy and stays. Check every early price by hand either way (no `updated_at` to tell them apart).
   - Open `/meetings` and one meeting's page: a meeting that starts on a date shows that date, not the evening before; a
     deadline shows the time it was typed as, with "CST" or "CDT".
     Undo (only if something is wrong, and before anyone saves a time): `fix-times-to-central-2026-12-08-undo.sql`.
     The live database had 23 meetings with every date at midnight UTC, no sessions, no items and no early prices when this was
     written, and nothing saved since the deploy, so the skipped list is expected to be empty.
2. **`fix-award-recipients-2026-12-08.sql`.** Four award recipients were cut at "pi" by the old mentor pattern (Luke
   Pickerill, Brittany Shapiro, Sara Ping, John Pinard). Check before:
   `SELECT person_name, mentor FROM award_recipient WHERE person_name IN ('Luke', 'Brittany Sha', 'Sara', 'John');` is the
   four wrong rows. Run it; the same query then returns nothing, and
   `SELECT person_name, institution, mentor FROM award_recipient WHERE id IN (SELECT recipient_id FROM award_fix_2026_12_08);`
   shows the corrected rows. Then, in the admin, People: run the name match again so the right people are made, and hide or
   merge the leftover people named only "Luke", "John", "Sara" or "Brittany Sha". Do this **before** `npm run import:awards`
   is ever run against this database: the seed now counts a row still holding the corrupt values as the corrected recipient
   (so it adds no second copy), but only the script repairs it. Undo: `fix-award-recipients-2026-12-08-undo.sql`.
3. **`backfill-abstract-format-2026-12-08.sql`.** Gives an accepted abstract with a released accept decision its oral or
   poster, where `format` is still empty (releasing did not set it before). Save the output of the `SELECT` in its header
   first (that list is its undo). Run it; the `SELECT` then returns no rows.

## Database rules, foreign keys and indexes

**Rules the database now holds (migration 0061, deploys with the merge).** `drizzle/0061_check_triggers.sql` adds a pair of
triggers to each table (`ck_<table>_ins`, `ck_<table>_upd`) that abort a write with a plain message when a column holds a word
outside its list (every `enum` column and every yes/no column in `app/db/schema.ts`), a price or amount is negative or not whole
cents, an early price is not under the price or lacks its end date, a limit is not 1 to 100,000, or a score is outside its
scale (a judge's 1 to 5; a reviewer's inside its criterion's scale). They are triggers, not table CHECKs, because SQLite can
add a CHECK only by rebuilding the table, and a rebuild is a contract migration that blocks automatic deploys (a rebuild is not
done by hand either, see the end of this section). The file is generated: `npx tsx scripts/db-constraints.ts` prints it, and
`tests/constraints.test.ts` fails if the file and the generator differ, so a new `enum` value needs a new migration that
drops and recreates that table's triggers.

- **Before the deploy.** Run each query that `npx tsx scripts/db-constraints.ts --violations` prints (several, five rules
  each, because D1 limits a compound SELECT) with `wrangler d1 execute <db> --remote --command "..."`, or paste them in the
  D1 console. Each returns only the rules some row breaks, with the count. An empty answer from all of them is the expected
  case. A row that breaks a rule is not blocked by it (the triggers see new writes only, and an update that leaves the broken
  column alone passes), but it should be corrected by hand.
- **Restoring a d1-dump.** The triggers do not get in the way of a restore, and nothing needs dropping. `@dustinedwards/d1-dump`'s
  `restoreDump` goes into an **empty** database (it refuses one that has a table): it creates the tables from the dump's
  `_schema.json`, inserts every row, rebuilds the FTS5 indexes, and only then creates the indexes and the triggers, so no
  `ck_` trigger fires on a restored row. A row from before the rules, one that breaks one, comes back as it was, and the
  restored database holds the rules again for new writes (`tests/trigger-safety.test.ts` restores such a dump and checks
  both). The nightly dump only reads, so triggers never touch it. The steps: create a new empty D1 database; run
  `restoreDump(newDb, backups, latestDump.prefix)` (or `npx d1-dump drill --dir <dump>` first, on a copy, to prove it);
  point the Worker's `DB` binding at it. A restore never runs into the live database's tables, so there is nothing to
  drop. Dropping a table drops its `ck_` triggers, so a table rebuilt by hand needs them recreated from
  `drizzle/0061_check_triggers.sql`.

**Two optional scripts were deleted, not run (decision of 2026-12-08).**

- **The foreign-key rebuild** (`rebuild-foreign-keys.sql`) would have given six columns `ON DELETE SET NULL`. It is unsafe on D1: D1
  enforces foreign keys in every query and a query cannot turn that off (Cloudflare Docs, D1 "Foreign keys"), so the file's
  `PRAGMA foreign_keys=OFF` does not stop `DROP TABLE author` from cascading into `author_affiliation`. Tried in a local D1 (Miniflare)
  with a parent table, a cascading child and the same rebuild steps in one batch, the child's two rows were gone afterwards. What it
  bought was small: the keys the live database has refuse a delete that would orphan a row (a plain "FOREIGN KEY constraint
  failed"), and the access layer already clears each column first. Do not rebuild a table that another table references with
  `ON DELETE CASCADE` on D1 without first copying the child rows out and putting them back. The remaining differences stay listed
  in `tests/foreign-keys.test.ts` as known, not as work to do.
- **The award text indexes** (`drop-award-text-indexes.sql`): `EXPLAIN QUERY PLAN` shows `LIKE '%term%'` and `lower(person_name) = ?`
  scanning `award_recipient` whatever the indexes, so they serve nothing. The table holds about 360 rows, so they cost nothing
  measurable, and dropping them would need a manual step plus an edit of `app/db/people-schema.ts` for no gain. They stay.
