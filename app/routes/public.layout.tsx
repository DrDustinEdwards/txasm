import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { Stack } from "capsomer/react/stack";
import { routerRenderLink } from "capsomer/react/link";
import { Outlet, useLocation, useMatches, useRouteLoaderData } from "react-router";
import { isHttpUrl } from "@dustinedwards/site-runtime/url";
import { initials } from "capsomer/behavior/avatar";
import { SiteHeader, type HeaderGroup, type HeaderSection } from "capsomer/react/site-header";
import type { Route } from "./+types/public.layout";
import type { loader as rootLoader } from "~/root";
import { getUserContext } from "~/lib/auth.server";
import { BrandFooter } from "~/components/brand-footer";
import { BrandWordmark } from "~/components/brand-wordmark";
import type { PlatformSettings } from "~/lib/data-access";
import { routeHydrates } from "@dustinedwards/site-runtime/deferred-scripts";
import { THEME_COOKIE, THEME_PREF_KEY, type Theme } from "~/lib/theme";
import { FEED_PATH, SITE_NAME } from "~/lib/site-meta";
import { ErrorPage, errorTitle } from "capsomer/react/error-page";

export async function loader({ request }: Route.LoaderArgs) {
  const { user, isAdmin, isReviewer, isJudge, isChair } = await getUserContext(request);
  return { email: user?.email ?? null, isAdmin, isReviewer, isJudge, isChair };
}

// The site's RSS feed (app/routes/rss.ts), on every public page so a reader finds it from any.
export const links: Route.LinksFunction = () => [
  { rel: "alternate", type: "application/rss+xml", title: "Texas Branch ASM", href: FEED_PATH },
];

const link = (label: string, href: string) => ({ id: `${href}-${label}`, label, href });

const MEETINGS_GROUPS: HeaderGroup[] = [
  {
    label: "Find a meeting",
    links: [link("Meetings", "/meetings"), link("Search abstracts", "/meetings#search-heading")],
  },
  {
    label: "Branch",
    links: [
      link("Newsletters", "/newsletters"),
      link("Trail", "/trail"),
      link("Sponsorship", "/sponsorship"),
    ],
  },
  {
    label: "Archive",
    links: [
      link("Past meetings", "/meetings#past-heading"),
      link("Abstract books", "/archive/abstract-books"),
      link("Past programs", "/archive/programs"),
    ],
  },
];

const AWARDS_GROUPS: HeaderGroup[] = [
  {
    links: [
      link("All awards", "/awards"),
      link("Awardees", "/awardees"),
      link("Nominations", "/award-nominations"),
    ],
  },
];

const isOn = (pathname: string, groups: HeaderGroup[]) =>
  groups.some((g) => g.links.some((l) => pathname === l.href || pathname.startsWith(`${l.href}/`)));

function PublicHeader({
  email,
  isAdmin,
  isReviewer,
  isJudge,
  isChair,
  wordmark,
  theme,
}: {
  email?: string | null;
  isAdmin?: boolean;
  isReviewer?: boolean;
  isJudge?: boolean;
  isChair?: boolean;
  wordmark?: string;
  theme: Theme | null;
}) {
  const { pathname } = useLocation();
  const hydrates = routeHydrates(useMatches());
  const sections: HeaderSection[] = [
    {
      id: "officers",
      label: "Officers",
      href: "/branch-officers",
      current: pathname.startsWith("/branch-officers"),
    },
    {
      id: "meetings",
      label: "Meetings",
      groups: MEETINGS_GROUPS,
      current: isOn(pathname, MEETINGS_GROUPS),
    },
    {
      id: "awards",
      label: "Awards",
      groups: AWARDS_GROUPS,
      current: isOn(pathname, AWARDS_GROUPS),
    },
  ];
  const rows = [
    { label: "My abstracts", href: "/my/abstracts" },
    { label: "My registrations", href: "/my/registrations" },
    ...(isReviewer ? [{ label: "Review", href: "/review" }] : []),
    ...(isJudge ? [{ label: "Judging", href: "/judging" }] : []),
    // An admin chairs every meeting, so the Admin entry covers them; a chair gets their own.
    ...(isChair && !isAdmin ? [{ label: "Chair tools", href: "/chair" }] : []),
    ...(isAdmin ? [{ label: "Admin", href: "/admin" }] : []),
    { label: "Account", href: "/account" },
  ].map((r) => ({ ...r, current: pathname.startsWith(r.href) }));
  return (
    <SiteHeader
      logo={{
        href: "/",
        label: wordmark || "TXASM",
        wordmark: <BrandWordmark className="txasm-wordmark" />,
      }}
      sections={sections}
      hydrate={hydrates}
      themePrefKey={THEME_PREF_KEY}
      themeCookie={THEME_COOKIE}
      themeInitial={theme ?? undefined}
      account={
        email
          ? {
              name: email,
              initials: initials(null, email),
              groups: [{ links: rows }],
              signOutAction: "/signout",
            }
          : undefined
      }
      signIn={email ? undefined : { href: SIGN_IN_PATH }}
      skipTo="#main"
      sheetTitle="Menu"
      renderLink={routerRenderLink}
    />
  );
}

function FooterLink({ label, url }: { label: string; url: string }) {
  // An outside address is a plain link; internal paths go through the router.
  if (isHttpUrl(url)) {
    return <a href={url}>{label}</a>;
  }
  return routerRenderLink({ href: url, children: label });
}

function PublicFooter({ settings }: { settings: PlatformSettings | undefined }) {
  const orgFullName = settings?.orgFullName ?? "";
  const copyrightName = settings?.orgName || orgFullName;
  const footerLinks = settings?.footerLinks ?? [];
  // Contact, the accessibility statement (devkit-a11y S6) and privacy are always offered; an admin's own link to the
  // same path stands in for each.
  const standing = [
    { label: "Contact", url: "/contact" },
    { label: "Accessibility", url: "/accessibility" },
    { label: "Privacy", url: "/privacy" },
  ].filter((link) => !footerLinks.some((own) => own.url === link.url));

  return (
    <footer className="cap-site-footer" data-tone="raised">
      <div className="cap-page cap-stack" data-gap="6">
        <nav className="cap-site-footer-links" aria-label="Footer">
          {footerLinks.map((link) => (
            <FooterLink key={`${link.label}-${link.url}`} label={link.label} url={link.url} />
          ))}
          {standing.map((link) => (
            <FooterLink key={link.url} label={link.label} url={link.url} />
          ))}
          {settings?.facebookUrl ? (
            <FooterLink label="Facebook group" url={settings.facebookUrl} />
          ) : null}
        </nav>
        <Stack gap={2}>
          {/* Decorative footer wordmark; the copyright line below names the org, so
              the wrapper is aria-hidden to keep it out of assistive tech. */}
          <span aria-hidden="true">
            <BrandFooter />
          </span>
          {copyrightName ? <p className="cap-site-footer-note">&copy; {copyrightName}</p> : null}
        </Stack>
      </div>
    </footer>
  );
}

// The frame of every public page, and of the error page a public route throws, so the header and footer stay. The
// error page's header is the signed-out one.
function Frame({
  user,
  children,
}: {
  user?: {
    email: string | null;
    isAdmin: boolean;
    isReviewer: boolean;
    isJudge: boolean;
    isChair: boolean;
  };
  children: React.ReactNode;
}) {
  const rootData = useRouteLoaderData<typeof rootLoader>("root");
  const settings = rootData?.settings;

  return (
    <div className="txasm-page">
      <PublicHeader {...user} wordmark={settings?.shortName} theme={rootData?.theme ?? null} />
      <main id="main" tabIndex={-1} className="cap-page txasm-main">
        {children}
      </main>
      <PublicFooter settings={settings} />
    </div>
  );
}

export default function PublicLayout({ loaderData }: Route.ComponentProps) {
  return (
    <Frame user={loaderData}>
      <Outlet />
    </Frame>
  );
}

// Capsomer's error page inside the frame. The frame's main wraps it, so the page is a div: one main. React puts the
// title in head (WCAG 2.4.2).
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return (
    <Frame>
      <title>{errorTitle(error, SITE_NAME)}</title>
      <ErrorPage error={error} home="/" as="div" />
    </Frame>
  );
}
