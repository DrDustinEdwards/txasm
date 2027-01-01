// The scheduled jobs, keyed by the cron that fires them (cloudflare.config.ts triggers). workers/app.ts runs the list
// for the cron it receives through runJobs, and /health's cronCheck reads every list, so a job whose trigger never
// fires warns as "never ran".
//
// Every minute: site-api's upkeep (Carrel's failed hooks tried again), with 50 seconds so a hung run never runs into the
// next minute's, the purge of the stored pages when a meeting's window opens or closes or its abstracts go public, and the re-render of stale pages.
// Daily at 03:00 UTC: the nightly D1 backup, the uploads copy, the page dates, the retention prune, the people links
// and the 404 and auth-event pruning, each stopped at its own timeout below. Weekly, Sundays at 03:00 UTC: the read of
// Cloudflare's email suppression list. The dump must land before capsid-backups' 11:23 UTC Amazon copy, or the copy
// takes the day before's dump and ages past 30 hours.
import {
  backupJob,
  DAILY_MINUTES,
  siteApiMaintenanceJob,
  type CronJob,
} from "@dustinedwards/site-runtime/cron";
import { pruneNotFoundJob } from "@dustinedwards/site-runtime/not-found";
import { pruneAuthEventsJob } from "@dustinedwards/site-runtime/sign-in";
import { backupUploads, runNightlyBackup } from "~/lib/backup.server";
import { runCarrelMaintenance } from "~/lib/carrel/handler.server";
import { rerenderStalePages } from "~/lib/carrel/render.server";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { getDataAccess, getRetention } from "~/lib/data-access";
import { purgeStoredPages, purgeWhenDatesPass } from "~/lib/meeting-dates.server";
import { runPageDates } from "~/lib/page-dates.server";
import { syncSuppressions } from "~/lib/suppression-sync.server";
import { getPaymentEvents } from "~/lib/data-access";
import { paymentMailer } from "~/lib/notify.server";
import {
  fillMissingFees,
  paymentProvider,
  reconcileOpenPayments,
} from "~/lib/payments/checkout.server";

const MINUTE_CRON = "* * * * *";
const DAILY_CRON = "0 3 * * *";
/** Sundays at 03:00 UTC (Saturday evening in Texas): Cloudflare counts weekdays from 1 = Sunday. */
const WEEKLY_CRON = "0 3 * * 1";
const WEEKLY_MINUTES = 7 * DAILY_MINUTES;

const FOUR_MINUTES = 4 * 60_000;
const PAYMENT_CHECK_MINUTES = 5;

export function cronJobs(env: Env): Record<string, CronJob[]> {
  return {
    [MINUTE_CRON]: [
      siteApiMaintenanceJob(() => runCarrelMaintenance(env)),
      // Registration and submission open and close, and abstracts go public, on their own dates: the stored pages are
      // purged at that minute, or by the first run after it that goes well.
      {
        name: "meeting-dates",
        everyMinutes: 1,
        timeoutMs: 20_000,
        run: async () => {
          const last = await env.DB.prepare(
            "SELECT last_ok_at FROM cron_runs WHERE name = 'meeting-dates'",
          ).first<{ last_ok_at: number | null }>();
          const passed = await purgeWhenDatesPass(env, new Date(), undefined, last?.last_ok_at);
          if (passed) logEvent("meeting_dates_passed", { meetings: passed });
        },
      },
      // A page a Prelum upgrade left on an older render is stored again within a minute of the deploy.
      {
        name: "rerender-stale",
        everyMinutes: 1,
        timeoutMs: 50_000,
        run: async () => {
          const done = await rerenderStalePages(env);
          if (!done) return;
          logEvent("render_stale", { pages: done });
          await purgeStoredPages("pages rendered again");
        },
      },
      // Every checkout that has not ended is settled with the provider (docs/payments.md): a webhook that never came,
      // or a payer who approved and closed the tab, is caught here within ten minutes of the checkout starting.
      {
        name: "payments-check",
        everyMinutes: PAYMENT_CHECK_MINUTES,
        timeoutMs: 50_000,
        // A run past its time is let finish before the next job: a capture is never cut off before it is recorded.
        holdOnTimeout: true,
        run: async () => {
          const provider = paymentProvider(env);
          if (!provider) return;
          // The mail it sends states times in the settings' zone, which reading them puts in place.
          await getDataAccess(env).settings.get();
          const counts = await reconcileOpenPayments(
            getPaymentEvents(env),
            provider,
            PAYMENT_CHECK_MINUTES * 60_000,
            paymentMailer(env),
          );
          if (counts.checked) logEvent("payments_checked", counts);
          // Payments recorded before fees were kept get theirs from PayPal's record of the capture, in a time of its own.
          const fees = await fillMissingFees(getPaymentEvents(env), provider);
          if (fees.filled) logEvent("payment_fees_filled", { payments: fees.filled });
          if (fees.stopped === "provider") {
            logEvent("payment_fees_stopped", { reason: "the provider failed" }, { level: "warn" });
          }
        },
      },
    ],
    [DAILY_CRON]: [
      backupJob(() => runNightlyBackup(env)),
      backupJob(() => backupUploads(env), {
        name: "backup-uploads",
        timeoutMs: FOUR_MINUTES,
      }),
      // The day each code-written page last changed, for /sitemap.xml's lastmod (app/lib/page-dates.server.ts).
      {
        name: "page-dates",
        everyMinutes: DAILY_MINUTES,
        timeoutMs: 2 * 60_000,
        run: () => runPageDates(env),
      },
      // Dietary, access and emergency-contact details 90 days after a meeting, contact messages after 12 months.
      {
        name: "retention",
        everyMinutes: DAILY_MINUTES,
        timeoutMs: 60_000,
        run: async () => {
          logEvent("retention_pruned", await getRetention(env).prune());
        },
      },
      // The People page's buttons, nightly: new officers, award names, authors and imported addresses are tied to their
      // people.
      {
        name: "people-links",
        everyMinutes: DAILY_MINUTES,
        // The first run after the job was added had the whole archive's unlinked authors to settle, each new person
        // several D1 writes, and was cut off at two minutes (the batches it had finished were kept). Four minutes
        // holds a backlog of that size; a normal night finds almost nothing to do.
        timeoutMs: FOUR_MINUTES,
        run: async () => {
          const made = await getDataAccess(env).people.linkEverythingNow();
          logEvent("people_links", made);
          // A name newly tied to a person changes what the abstract and award pages show.
          const links = [made.officers, made.authors, made.awards].reduce(
            (n, r) => n + r.linked,
            0,
          );
          if (links > 0) await purgeStoredPages("people were linked");
        },
      },
      pruneNotFoundJob(env.DB),
      pruneAuthEventsJob(env.DB),
    ],
    [WEEKLY_CRON]: [
      // The bounces Cloudflare learns of after it accepted a message (hard bounces and spam complaints) are marked
      // undeliverable on the people they belong to. A send Cloudflare refuses is marked at once, so weekly is enough
      // (Dustin, 2026-12-11; app/lib/suppression-sync.server.ts, docs/mail.md).
      {
        name: "suppression-sync",
        everyMinutes: WEEKLY_MINUTES,
        timeoutMs: 2 * 60_000,
        run: async () => {
          await syncSuppressions(env);
        },
      },
    ],
  };
}

export function allCronJobs(env: Env): CronJob[] {
  return Object.values(cronJobs(env)).flat();
}
