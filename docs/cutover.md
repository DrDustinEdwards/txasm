# Cutover: txasm.org moved from WordPress to this Worker (2026-12-10)

`txasm.org` and `www.txasm.org` (which redirects to the bare name) are custom domains of the Worker since 2026-12-10.
The zone is on Cloudflare DNS. This records what the move changed, what is still open, and how to go back.

## What the move changed

1. **Email sending.** The zone is onboarded for Email Sending (SPF, DKIM and bounce records), `wrangler.jsonc` has the
   `send_email` binding and `"EMAIL_ENABLED": "true"`, and `EMAIL_FROM` is `no-reply@txasm.org`.
2. **`BETTER_AUTH_URL`** (Worker secret) is `https://txasm.org`. It is Better Auth's `baseURL`
   (`app/lib/auth.server.ts`), the base of every sign-in link, the PayPal return address and the passkey `rpID`. A
   passkey made on the old workers.dev host does not work here: its holder signs in by email once and adds a new one.
3. **Turnstile.** The widget's hostname list includes `txasm.org`; the server checks the token's hostname against the
   hostname of `BETTER_AUTH_URL` (site-runtime `./sign-in`).
4. **Access.** The `txasm-login` application covers `txasm.org/admin/access` only (same `ACCESS_AUD`). Access may sign
   an admin in with any address on the admin roster (`app/lib/access.server.ts`), and the way to it is a page load.
5. **PayPal.** The live app's webhook URL is `https://txasm.org/api/payments/paypal/webhook` (`docs/payments.md`); the
   webhook ID did not change.
6. **`wrangler.jsonc`.** `routes` names both hostnames as custom domains and `PUBLIC_ORIGIN` is `https://txasm.org`.
   Naming routes turns the workers.dev address off, so nothing else serves the site.
7. **CI.** The live gate (`.github/workflows/ci.yml`) and the drift check (`.github/workflows/access-drift.yml`) read
   `https://txasm.org` unless the repository variable `SITE_URL` says otherwise.
8. **Carrel.** `SITE_TXASM_ORIGIN` in Carrel's own configuration is `https://txasm.org`.
9. **Old addresses.** `app/lib/legacy-redirects.ts` sends every old WordPress URL to its new page.

## Still open

- **Incoming mail.** `MX` still names the old host, whose forwarders deliver mail for `@txasm.org`. The site's own
  forwards (Email Forwards in the admin area, `workers/mail.ts`) take over when Email Routing is enabled with a
  catch-all rule to this Worker and every destination inbox is verified in Cloudflare. Then set `_dmarc` from `p=none`
  to `quarantine` or `reject`.
- **Search engines.** Verify the `txasm.org` domain property in Google Search Console and submit
  `https://txasm.org/sitemap.xml`.
- **Registrar.** The name is still registered at the old registrar; the transfer does not affect serving.

## Going back

The WordPress host is kept for a few weeks. To go back: take `routes` out of `wrangler.jsonc` and deploy, point the
`txasm.org` DNS records at the WordPress host, set `BETTER_AUTH_URL`, `PUBLIC_ORIGIN` and the CI default back to the
workers.dev address, put the Access application's domain and the PayPal webhook URL back. Passkeys made on `txasm.org`
in between stop working.

## Version affinity and the gradual rollout

`.github/workflows/ci.yml` deploys at once (`gradual-percent: 0`) because, at a 10% split, a page one version served can
ask the other for a hashed stylesheet or script and get a 404. Version affinity (every request with the same key reaches
the same version) is the fix, and it needs a Transform Rule on the zone, which does not run on `*.workers.dev`
(Cloudflare Docs, "Version affinity" and "Gradual rollouts" under Static assets). The zone is on Cloudflare and the
Worker is on `txasm.org`, so the rule can be made:

1. Rules, Transform Rules, Modify Request Header, Create rule on the `txasm.org` zone. Name: `Worker version key`. When
   incoming requests match: Hostname equals `txasm.org` or equals `www.txasm.org` (every hostname that serves the site, and
   the workers.dev address is off, so no other one does). Then: Set dynamic, header name `Cloudflare-Workers-Version-Key`,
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

## One-off data fixes

There are none to run. The 2026-12-08 fixes (times moved to Central, the content corrections, the four award names) ran
on the live database that day and their scripts are out of the repo; the format backfill found nothing to change. A fix
to live rows is never a migration (devkit-migrations refuses a migration that updates rows): it is a reviewed script that
keeps before-images, runs only when Dustin says to after a `d1-dump` backup, and is deleted once it has run.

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
