// Server-only: when a date that changes the public pages passes (abstracts going public, registration or submission
// opening or closing). The public pages are stored by the edge for a day and nothing writes at that moment, so they
// would show the old state until they expire. The minute cron asks which meetings' date has passed since its last good
// run and, if any, purges the stored pages.
import { purgeViaRenderer } from "@dustinedwards/site-runtime/edge-cache";
import { getDataAccess } from "./data-access";

/** The span a run looks back over with no earlier good run to go by, and the overlap with the one before it. */
const WINDOW_MS = 60_000;
/** The stored pages last a day, so a date older than that needs no purge. */
const DAY_MS = 86_400_000;

/**
 * Drops the stored public pages. A purge that did not go through throws, so the job that asked is recorded as failed
 * (/health shows it) and does not count the work as done.
 */
export async function purgeStoredPages(
  why: string,
  purge: (why: string) => Promise<unknown> = purgeViaRenderer,
) {
  if ((await purge(why)) !== true) throw new Error(`The stored pages were not purged: ${why}.`);
}

/**
 * Purges the stored public pages when a meeting's date passed since the job last ran well (`lastOkAt`, epoch ms): a
 * minute that was missed, or whose purge failed, is made up by the next one. How many meetings had a date.
 */
export async function purgeWhenDatesPass(
  env: Env,
  now: Date = new Date(),
  purge?: (why: string) => Promise<unknown>,
  lastOkAt: number | null = null,
): Promise<number> {
  const from = Math.max(now.getTime() - DAY_MS, (lastOkAt ?? now.getTime()) - WINDOW_MS);
  const passed = await getDataAccess(env).editions.countDatesPassed(new Date(from), now);
  if (passed > 0) await purgeStoredPages("a meeting date passed", purge);
  return passed;
}
