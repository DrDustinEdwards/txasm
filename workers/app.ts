import { cronLockOf } from "../app/lib/bindings.server";
import { standardFiles } from "@drdustinedwards/site-helpers/files";
import { markdownCopies } from "@drdustinedwards/site-helpers/markdown-copy";
import { operatorJobTools } from "@dustinedwards/site-runtime/cron";
import { tickerFor } from "@dustinedwards/site-runtime/cron-lock/durable-object";
import { renderHtml } from "@dustinedwards/site-runtime/render-html";
import { isSiteApiRequest } from "@dustinedwards/site-api";
import { env as vars, WorkerEntrypoint } from "cloudflare:workers";
import { publicOrigin } from "@dustinedwards/site-runtime/http";
import type { ServerBuild } from "react-router";
import {
  defineSite,
  siteRenderer,
  siteWorker,
  type GatewayStep,
} from "@dustinedwards/site-runtime/worker";
import { withSecurityHeaders } from "../app/lib/security-headers";
import { carrelRequestApi } from "../app/lib/carrel/handler.server";
import { pagePreviewContext } from "../app/lib/preview-context";
import { allCronJobs, cronJobs } from "../app/lib/cron.server";
import { handleMail } from "./mail";
import { setPageRenderer } from "@drdustinedwards/site-helpers/lastmod";
import { backupStatus } from "../app/lib/backup.server";
import { earlyRedirect } from "../app/lib/legacy-redirects";
import { FONT_PRELOADS } from "../app/lib/preloads";
import { BRAND_NAVY } from "../app/lib/brand";
import { cacheLlmsFull, withProgramCopies } from "../app/lib/program-copies";
import { getDataAccess } from "../app/lib/data-access";
import { outcomeStore } from "../app/lib/outcome-store";
import {
  INDEXNOW_KEY,
  CRAWLER_DISALLOW,
  ROBOTS_DISALLOW,
  SITE_ORIGIN,
  isPrivatePath,
  setSiteOrigin,
  siteLabelsOf,
} from "../app/lib/site-meta";

setSiteOrigin(publicOrigin(vars, SITE_ORIGIN));

/**
 * Carrel's site API under /api/carrel/v1 and its preview links (/preview/<token>, no key): the page's current source in
 * the site's stylesheet, noindex and never stored, and the package's no-referrer stays (the set does not overwrite), so
 * the token, which is the address, is never sent on. A preview renders the page's own route in-process, with the
 * preview in place of the published row, never through the edge cache. A write it accepts (a page, a picture) purges
 * the stored pages; an admin write does too (the shared purgeAfter, /admin).
 */
const carrel: GatewayStep<Env> = async (request, env, ctx, kit) => {
  if (!isSiteApiRequest(kit.url)) return undefined;
  const api = await carrelRequestApi(env, await kit.stylesheets(), (path, preview) =>
    kit.render(new Request(new URL(path, kit.url.origin), { headers: { Accept: "text/html" } }), {
      set: (context) => context.set(pagePreviewContext, preview),
    }),
  );
  if (api.matchesPreviewLink(request)) return api.servePreviewLink(request);
  if (!api.matches(request)) return undefined;
  const response = await api.handle(request, ctx);
  kit.purgeAfterWrite(request, response, `carrel ${request.method} ${kit.url.pathname}`);
  return response;
};

/**
 * The site's Worker (site-runtime ./worker): the gateway, the Renderer the Workers cache stores the public pages from,
 * the request log and the crons. What is txasm's own: its security set, Carrel's site API, the operator API's tools,
 * its machine files, the paths never stored, the hover prefetch's exclusions, the text font's preload, the admin idle sign-out and the
 * cron lists (app/lib/cron.server.ts).
 */
const site = defineSite<Env>({
  // The maintenance page's name, read before any database: the sender name the mail uses.
  name: vars.EMAIL_FROM_NAME,
  serverBuild: () => import("virtual:react-router/server-build") as Promise<ServerBuild>,
  mode: import.meta.env.MODE,
  withSecurityHeaders,
  // An old WordPress address with a trailing slash goes to its new page in one hop, and a capitalized hub address to its
  // lowercase one, before the platform's own trailing-slash redirect (app/lib/legacy-redirects.ts).
  canonical: { before: (request) => earlyRedirect(request) },
  // robots.txt (the family bot policy; a copy served on any other host is Disallow: / for everyone),
  // ai.txt (named from the settings in D1), site.webmanifest and the IndexNow key file (Prelum's standardFiles).
  files: (request, env) =>
    standardFiles({
      origin: SITE_ORIGIN,
      disallow: CRAWLER_DISALLOW,
      indexNowKey: INDEXNOW_KEY,
      ai: async () => {
        const settings = await getDataAccess(env).settings.get();
        return {
          name: siteLabelsOf(settings).name,
          contact: settings.contactEmail ?? `${SITE_ORIGIN}/contact`,
        };
      },
      // The names are the platform settings', read when the manifest is asked for.
      manifest: async () => {
        const labels = siteLabelsOf(await getDataAccess(env).settings.get());
        return {
          name: labels.full,
          shortName: labels.name,
          themeColor: BRAND_NAVY,
          backgroundColor: "#ffffff",
        };
      },
    })(request),
  // What the hover prefetch never fetches: every private path that is a plain prefix (robots.txt's Disallow list), and
  // the files under /documents and /media, which open as files. A pattern such as /meetings/*/register is not a prefix
  // (the rules take none): every link to one carries data-no-prefetch, and a test (tests/routes.test.ts) fails when one does not.
  speculationExclude: [
    ...ROBOTS_DISALLOW.filter((path) => !path.includes("*")),
    "/documents",
    "/media",
  ],
  // Capsid Admin's backups and run_job, behind the OPERATOR_TOKEN bearer.
  operator: (env) =>
    operatorJobTools({
      db: env.DB,
      jobs: () => allCronJobs(env),
      lock: cronLockOf(env),
      backupStatus: () => backupStatus(env),
      files: ["uploads"],
    }),
  steps: [carrel],
  // Writes that change what the public pages show: the admin's, an author's edit or withdrawal, an account's removal, and a person hiding or showing their own page (/my/record).
  purgeAfter: ["/admin", "/abstracts", "/account", "/my"],
  // The last purge that failed, kept until one goes through, for /health's cache-purge warning.
  purgeKv: (env) => outcomeStore(env.DB),
  // Never stored: private paths (robots.txt's Disallow list), the media library, documents, and any path with a file
  // extension but .data (robots.txt, sitemap.xml, the feed: their own hour of Cache-Control, which the Workers cache
  // would honor without a purge). A cookie (a session or the chosen theme) already means a live render.
  cacheable: (_request, url) => {
    const path = url.pathname;
    if (isPrivatePath(path) || path.startsWith("/media/") || path.startsWith("/documents/"))
      return false;
    const last = path.slice(path.lastIndexOf("/") + 1);
    return !last.includes(".") || last.endsWith(".data");
  },
  // Early Hints: the text's font beside the root stylesheet.
  preloads: FONT_PRELOADS,
  // Prelum's markdownCopies: each public page has a Markdown copy at its path plus .md, answers Accept: text/markdown, and
  // /llms-full.txt is built from the sitemap. The private paths, the files, a meeting's abstract records and each
  // person's page (an agent fetches those one at a time, from the pages that link them) are left out,
  // which keeps the rest under Prelum's 200-page limit so the file is whole.
  // A program page with no program has no copy (program-copies.ts).
  wrap: (handler) =>
    cacheLlmsFull(
      withProgramCopies(
        markdownCopies(handler, {
          origin: SITE_ORIGIN,
          siteMarkdown: false,
          skip: (path) =>
            isPrivatePath(path) ||
            ["/media", "/documents", "/preview", "/health"].some(
              (prefix) => path === prefix || path.startsWith(`${prefix}/`),
            ),
          llmsFullSkip: (path) =>
            /^\/meetings\/[^/]+\/abstracts\/[^/]+$/.test(path) || /^\/people\/[^/]+$/.test(path),
        }),
        handler,
        async (env, slug) =>
          (await getDataAccess(env).programSessions.listSlugsWithProgram()).includes(slug),
      ),
    ),
  // An admin idle for an hour is signed out of Access (site-runtime ./access).
  adminIdle: [{ secret: (env) => env.ADMIN_IDLE_SECRET }],
  cron: cronJobs,
});

// The daily page-dates job reads each tracked page as the Renderer would render it (app/lib/page-dates.server.ts).
setPageRenderer((path, env) => renderHtml(site, new Request(`${SITE_ORIGIN}${path}`), env));

export class Renderer extends siteRenderer(WorkerEntrypoint<Env>, site) {}

export class CronTicker extends tickerFor((env) => cronJobs(env)) {}

// Mail for an address at the site's domain comes in through Email Routing's catch-all rule (workers/mail.ts).
export default { ...siteWorker(site), email: handleMail } satisfies ExportedHandler<Env>;

// The sign-in's per-address limits (RATE_LIMITER, app/lib/auth.server.ts).
export { RateLimiter } from "@dustinedwards/site-runtime/rate-limit/durable-object";
export { CronLock } from "@dustinedwards/site-runtime/cron-lock/durable-object";
