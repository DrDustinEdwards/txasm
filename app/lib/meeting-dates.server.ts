// Server-only: when a date that changes the public pages passes (abstracts going public, registration or submission
// opening or closing). The public pages are stored by the edge for a day and nothing writes at that moment, so they
// would show the old state until they expire. The minute cron asks which meetings' date has just passed and, if any,
// purges the stored pages.
import { purgeViaRenderer } from "@dustinedwards/site-runtime/edge-cache";
import { getDataAccess } from "./data-access";

/** The span each run looks back over: the cron runs every minute, so a date is seen by one run. */
const WINDOW_MS = 60_000;

/** Purges the stored public pages when a meeting's date passed in the last minute; how many meetings had one. */
export async function purgeWhenDatesPass(
  env: Env,
  now: Date = new Date(),
  purge: (why: string) => Promise<unknown> = purgeViaRenderer,
): Promise<number> {
  const passed = await getDataAccess(env).editions.countDatesPassed(
    new Date(now.getTime() - WINDOW_MS),
    now,
  );
  if (passed > 0) await purge("a meeting date passed");
  return passed;
}
