// Server-only: when a scheduled meeting's abstracts become public. The public pages are stored by the edge for a day and
// nothing writes at that moment, so the abstracts, their counts and their links would stay hidden until the stored
// pages expire. The minute cron asks which meetings' date has just passed and, if any, purges the stored pages.
import { purgeViaRenderer } from "@dustinedwards/site-runtime/edge-cache";
import { getDataAccess } from "./data-access";

/** The span each run looks back over: the cron runs every minute, so a date is seen by one run. */
const OPENED_WINDOW_MS = 60_000;

/** Purges the stored public pages when a meeting's abstracts became public in the last minute; how many opened. */
export async function purgeWhenAbstractsOpen(
  env: Env,
  now: Date = new Date(),
  purge: (why: string) => Promise<unknown> = purgeViaRenderer,
): Promise<number> {
  const opened = await getDataAccess(env).editions.countAbstractsOpenedBetween(
    new Date(now.getTime() - OPENED_WINDOW_MS),
    now,
  );
  if (opened > 0) await purge("abstracts public date reached");
  return opened;
}
