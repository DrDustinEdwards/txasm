/// <reference types="node" />
// The Worker's configuration (cf 1, @cloudflare/vite-plugin 2). Secrets are set with `cf workers secrets`, never here.
// wrangler.jsonc keeps only the local D1 and R2 the hand-run load scripts (scripts/import-*.ts, load-documents.ts) read.
import { bindings, defineConfig, exports, triggers } from "cf/config";

export default defineConfig({
  worker: {
    name: "txasm",
    // No newer than the workerd that @cloudflare/vite-plugin bundles supports, or `npm run dev` refuses to start.
    compatibilityDate: "2026-12-22",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./workers/app.ts",
    // The site is served on its Custom Domains only; www answers too, so an old link to it lands on the site.
    workersDev: false,
    previewUrls: false,
    domains: ["txasm.org", "www.txasm.org"],
    // Run the Worker next to D1. The primary is in Chicago (ENAM, D1 `served_by_colo` ORD), so the hint is Azure's
    // Chicago region: with aws:us-east-1 (Virginia) each D1 trip took about 48 ms (Workers traces, 2026-12-12), where
    // germomics, whose primary is in Virginia, takes about 12. Static assets are still served from the visitor's colo.
    placement: {
      region: "azure:northcentralus",
    },
    // The public pages' edge cache (workers/app.ts, site-runtime ./edge-cache). The default export is the GATEWAY,
    // cache disabled, so it runs on every request: writes, Carrel's API, signed-in and private pages and any request
    // with a cookie answer there. It calls the Renderer through ctx.exports with the path as the cache key, and the
    // Renderer's responses are stored when a route marks them shared. Admin and Carrel writes purge the "pages" tag.
    // No `cross_version_cache`, so the Worker version stays in the key and every deploy starts cold.
    cache: {
      enabled: true,
    },
    // A low-traffic site can keep every log; traces are sampled to stay inside the plan's event budget.
    observability: {
      enabled: true,
      // Sign-in links and a test meeting's link carry their key in the query string; the logs keep the path only.
      redactQueryString: true,
      logs: {
        enabled: true,
        headSamplingRate: 1,
        invocationLogs: true,
      },
      traces: {
        enabled: true,
        headSamplingRate: 0.1,
      },
    },
    // Every minute, daily at 03:00 UTC, and Sundays at 03:00 UTC (Cloudflare's 1 is Sunday): the jobs are in
    // app/lib/cron.server.ts. Mail reaches the Worker through Email Routing's catch-all rule, set in the dashboard.
    triggers: [
      triggers.scheduled({ schedule: "* * * * *" }),
      triggers.scheduled({ schedule: "0 3 * * *" }),
      triggers.scheduled({ schedule: "0 3 * * 1" }),
    ],
    env: {
      // The deployed commit for /health's `sha`: the deploy job's build reads GITHUB_SHA. Empty for a local build.
      DEPLOY_SHA: bindings.text(process.env.GITHUB_SHA ?? ""),
      // EMAIL_ENABLED and SEND_EMAIL together make the site's email live.
      EMAIL_ENABLED: bindings.text("true"),
      EMAIL_FROM: bindings.text("no-reply@txasm.org"),
      EMAIL_FROM_NAME: bindings.text("TXASM"),
      // The site's public address: IndexNow, webmentions and Carrel name it (app/lib/site-meta.ts publicOrigin).
      PUBLIC_ORIGIN: bindings.text("https://txasm.org"),
      DB: bindings.d1({ name: "txasm", id: "278762e5-7319-4786-946b-4dff49b46d32" }),
      UPLOADS: bindings.r2({ name: "txasm-uploads" }),
      BOOKS: bindings.r2({ name: "txasm-books" }),
      // The nightly D1 dumps and the uploads copy (app/lib/backup.server.ts). Its lock rule holds backups/json/ 13 days.
      BACKUPS: bindings.r2({ name: "txasm-backups" }),
      // The deployed version's id and time: /health's cron check holds a job's "never ran" warning until its first
      // window since the deploy has passed.
      CF_VERSION_METADATA: bindings.versionMetadata(),
      // CSP violation reports (/csp-report), per address. Loose, because a page tripping ten rules sends ten.
      // namespace must be unique to this site: sites in one account that share one share counters.
      CSP_REPORT_RATE_LIMIT: bindings.rateLimit({
        namespace: "7402",
        simple: { limit: 60, period: 60 },
      }),
      // site-runtime's exact rate limiter (./rate-limit), exported from workers/app.ts: the sign-in's per-address
      // limits (app/lib/auth.server.ts, emailLimiter) and Carrel's site API (app/lib/carrel). One SQLite-backed
      // instance per key. CronLock leases each job so one never runs twice at once; CronTicker reruns a sub-hourly
      // job whose minute trigger was missed (./cron-lock).
      RATE_LIMITER: bindings.durableObject({ worker: "txasm", exportName: "RateLimiter" }),
      CRON_LOCK: bindings.durableObject({ worker: "txasm", exportName: "CronLock" }),
      CRON_TICKER: bindings.durableObject({ worker: "txasm", exportName: "CronTicker" }),
      // Browser Rendering for the abstract book PDF. Generate in a batch job, not a user request, to stay inside the
      // quota.
      BROWSER: bindings.browser(),
      // The media library (app/lib/carrel/media-adapter.server.ts), whose files are in UPLOADS under media/.
      // Images serves each page picture's sizes from its one original (/media/<key>?w=, site-runtime ./image)
      // and makes the edits an editor asks for. Without it the route serves the original and says so in x-image.
      IMAGES: bindings.images({}),
      // Cloudflare Email Service (Email Sending). txasm.org is onboarded (SPF, DKIM and bounce records), so
      // no-reply@txasm.org is a verified sender.
      SEND_EMAIL: bindings.sendEmail({}),
    },
    // Lifecycle changes (delete, rename, transfer) are made by editing this map. Gradual deploys are not offered for a
    // Worker that declares Durable Objects here, so the deploy ships at once.
    exports: {
      default: exports.worker({ cache: { enabled: false } }),
      Renderer: exports.worker({ cache: { enabled: true } }),
      RateLimiter: exports.durableObject({ storage: "sqlite" }),
      CronLock: exports.durableObject({ storage: "sqlite" }),
      CronTicker: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
