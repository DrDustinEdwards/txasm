// /health: site-runtime's siteHealthResponse, 503 only when D1 does not answer (`ping`, the one fail-level check):
// every page, sign-in, submission and review reads D1. Everything else is "warn" and 200 because the site still serves:
// a stale or missing dump or uploads copy, a failed, stopped or never-run job (`cron_runs`), a run of failed sign-ins or
// sign-in mails in the last hour (`auth_events`), a failed purge of the stored pages, and each binding below. The two
// content buckets are warn by choice: with UPLOADS down only figures, camera-ready files and library pictures fail, with
// BOOKS down only generated books.
//
// SEND_EMAIL and BROWSER are probed by presence only (a send mails someone; a session is billed).
// Not probed: BACKUPS (a dead bucket shows as a stale backup) and the two rate limit bindings (a read spends the count).
// `sha` is the deployed commit, passed by CI's deploy as DEPLOY_SHA. No table names, counts or keys.
import {
  authSpikeCheck,
  browserCheck,
  durableObjectCheck,
  emailCheck,
  aiOutcomeCheck,
  imagesCheck,
  purgeCheck,
  r2Check,
  siteHealthResponse,
} from "@dustinedwards/site-runtime/health";
import type { Route } from "./+types/health";
import { backupStatus } from "~/lib/backup.server";
import { allCronJobs } from "~/lib/cron.server";
import { outcomeStore } from "~/lib/outcome-store";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";

export function loader({ context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  return siteHealthResponse(env, {
    backup: () => backupStatus(env),
    jobs: allCronJobs(env),
    checks: [
      { ...r2Check("uploads", env.UPLOADS), level: "warn" },
      { ...r2Check("books", env.BOOKS), level: "warn" },
      imagesCheck("images", env.IMAGES),
      durableObjectCheck("rate-limiter", env.RATE_LIMITER),
      browserCheck("browser", env.BROWSER),
      // Proves the SEND_EMAIL binding is there; it mails no one.
      emailCheck("email", env.SEND_EMAIL),
      // A run of failed sign-ins or sign-in mails in the last hour (auth_events), warn only.
      authSpikeCheck(env.DB),
      aiOutcomeCheck("alt-text", outcomeStore(env.DB)),
      // A purge that failed after a write: public pages may be a day old until the next one goes through.
      purgeCheck(outcomeStore(env.DB)),
    ],
  });
}
