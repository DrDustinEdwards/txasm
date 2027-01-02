import { createContext, Outlet, useMatches, useRouteLoaderData } from "react-router";
import type { Route } from "./+types/root";
import { iconLinks } from "@drdustinedwards/site-helpers/icons";
import { LinkPrefetch } from "capsomer/react/link";
import { ErrorPage } from "capsomer/react/error-page";
import type { PlatformSettings } from "~/lib/data-access";
import { Document } from "capsomer/react/document";
import { SITE_SCRIPT } from "virtual:islands";
import { routeHydrates } from "@dustinedwards/site-runtime/deferred-scripts";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { readThemeCookie } from "capsomer/theme-server";
import { THEME_COOKIE } from "~/lib/theme";
import { errorPageTitle, SITE_ORIGIN, setSiteOrigin } from "~/lib/site-meta";
import { setMeetingZone } from "~/lib/format";
import { setOrganization } from "~/lib/brand";
import { testMeetingGuard } from "~/lib/test-meeting-guard.server";
import { viewingAsLine } from "~/lib/view-as-line.server";
// Inter from txasm's own origin (Fontsource, the file Google Fonts serves, bundled under /assets/): no stylesheet
// from fonts.googleapis.com blocking the first paint, and no second origin to connect to. The variable file carries
// Inter's optical sizes, as the Google request asked for.
import "@fontsource-variable/inter/opsz.css";
import "@fontsource-variable/inter/opsz-italic.css";
import "./app.css";
// The short utility names the pages use (.small, .grow, .span-2), after app.css so they win a tie with its rules.
import "./styles/utilities.css";

const settingsContext = createContext<PlatformSettings | null>(null);

// Reading the settings puts the time zone and the organization's facts in place (data-access/settings.ts), so it runs
// before any loader or action formats a date. A media or document file formats none.
const siteSettings: Route.MiddlewareFunction = async ({ request, context }) => {
  if (/^\/(media|documents)\//.test(new URL(request.url).pathname)) return;
  const { env } = context.get(cloudflareContext);
  context.set(settingsContext, await getDataAccess(env).settings.get());
};

// The second is the guard in front of every page under a meeting: a test meeting is a 404 without its link
// (docs/test-meeting.md).
export const middleware: Route.MiddlewareFunction[] = [siteSettings, testMeetingGuard];

export const links: Route.LinksFunction = () => [
  // The starburst mark, squared: legible at tab size where the full wordmark would not.
  ...iconLinks(),
];

export async function loader({ request, context }: Route.LoaderArgs) {
  const theme = readThemeCookie(request, THEME_COOKIE);
  const { env } = context.get(cloudflareContext);
  const settings = context.get(settingsContext) ?? (await getDataAccess(env).settings.get());
  // The origin this page was served from, for the share card's address (pageHead), and the site's own.
  const viewingAs = await viewingAsLine(request);
  return {
    theme,
    settings,
    viewingAs,
    origin: new URL(request.url).origin,
    siteOrigin: SITE_ORIGIN,
  };
}

// Paths a hovered link must not prefetch (a prefetch runs the loader), beyond the family's
// NEVER_PREFETCH that capsomer/react/link already skips: sign-out here is /signout, and
// /admin/access is the one path the Cloudflare Access application covers.
const NO_PREFETCH = ["/signout", "/admin/access"];

export function Layout({ children }: { children: React.ReactNode }) {
  // data-theme is set server-side from the cookie so the SSR render matches the
  // chosen theme with no flash. When absent, prefers-color-scheme decides.
  // Capsomer's navy family and txasm's site layer (Inter) apply to the page.
  const data = useRouteLoaderData<typeof loader>("root");
  // In the browser, before anything formats a date or names the site: the same values the server used.
  if (data) {
    setSiteOrigin(data.siteOrigin);
    setMeetingZone(data.settings.timeZone);
    setOrganization(data.settings);
  }
  // Hydration is opt-in by route (`handle = { hydrate: true }`): the apps (sign-in, submission and editing, review,
  // account, the admin and chair areas) hydrate. Every other page is read-only and sends no React: its header, theme
  // button, tabs and PDF viewer run from /site.js (app/site.ts) and its islands, and its forms are plain GETs and
  // POSTs that React Router's loaders and actions answer as documents.
  return (
    <Document
      family="navy"
      site="txasm"
      theme={data?.theme}
      hydrate={routeHydrates(useMatches())}
      script={SITE_SCRIPT}
      head={<meta name="text-scale" content="scale" />}
    >
      <LinkPrefetch exclude={NO_PREFETCH}>{children}</LinkPrefetch>
    </Document>
  );
}

export default function App() {
  return <Outlet />;
}

// Capsomer's error page (404, 410, 500 in plain words, noindex, the stack only in development). The public header and
// footer read loader data the error path does not have, so they are left out, as before.
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const settings = useRouteLoaderData<{ settings?: PlatformSettings }>("root")?.settings;
  return (
    <>
      <title>{errorPageTitle(error, settings)}</title>
      <ErrorPage error={error} home="/" dev={import.meta.env.DEV} />
    </>
  );
}
