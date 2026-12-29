// Carrel's site API, mounted by workers/app.ts at /api/carrel/v1, with its preview links at /preview/<token>. One key
// (CARREL_SITE_KEY, a Worker secret) reaches only that prefix and nothing else on the site.
import { rateLimiterOf } from "../bindings.server";
import { submitIndexNow } from "@drdustinedwards/site-helpers/indexnow";
import {
  createSiteApi,
  indexNowHook,
  webmentionHook,
  type PublishHook,
} from "@dustinedwards/site-api";
import { d1SiteApiStore } from "@dustinedwards/site-api/store";
import { siteNames } from "../site-names.server";
import { INDEXNOW_KEY, SITE_ORIGIN } from "~/lib/site-meta";
import { publicOrigin } from "@dustinedwards/site-runtime/http";
import { createCarrelAdapter, type RenderPage } from "./adapter.server";

/**
 * Only what changes a page a reader sees. A save to a txasm page changes its working copy, never the live route, yet
 * is announced as an "update"; a publish is what moves the page.
 */
function liveChanges(hook: PublishHook): PublishHook {
  return { ...hook, run: (event) => (event.action === "update" ? true : hook.run(event)) };
}

function carrelApi(
  env: Env,
  options: {
    renderVersion?: string;
    stylesheets?: string[];
    renderPage?: RenderPage;
    siteName?: string;
  } = {},
) {
  // The replay store (safe retries by change id), preview links, failed hooks' retries and the webmentions sent
  // (drizzle/0027_site_api_tables.sql).
  const store = d1SiteApiStore(env.DB);
  return createSiteApi({
    adapter: createCarrelAdapter(env, options),
    key: env.CARREL_SITE_KEY,
    limiter: rateLimiterOf(env),
    store,
    // A changed live page tells IndexNow and the pages it links to, under ctx.waitUntil (workers/app.ts passes ctx);
    // IndexNow sends nothing for a request from another origin (workers.dev, a preview).
    hooks: [
      liveChanges(
        indexNowHook({
          submit: submitIndexNow,
          origin: publicOrigin(env, SITE_ORIGIN),
          key: INDEXNOW_KEY,
        }),
      ),
      liveChanges(webmentionHook({ store })),
    ],
  });
}

export async function carrelRequestApi(env: Env, stylesheets: string[], renderPage: RenderPage) {
  const { RENDER_VERSION } = await import("@drdustinedwards/site-helpers/render/nomath");
  const { orgName, shortName, orgFullName } = await siteNames(env);
  return carrelApi(env, {
    renderVersion: RENDER_VERSION,
    stylesheets,
    renderPage,
    siteName: orgName || shortName || orgFullName,
  });
}

/**
 * The per-minute cron's job (workers/app.ts): site-api's upkeep. Hooks that failed earlier are tried again; one that
 * fails again fails the job, and is tried next minute.
 */
export async function runCarrelMaintenance(env: Env): Promise<void> {
  await carrelApi(env).runMaintenance();
}
