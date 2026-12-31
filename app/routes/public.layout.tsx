import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { copyright } from "capsomer/behavior/family-footer";
import { footerColumns } from "~/lib/footer-links";
import "~/styles/footer.css";
import { routerRenderLink } from "capsomer/react/link";
import {
  Outlet,
  type ShouldRevalidateFunction,
  useLocation,
  useMatches,
  useRouteLoaderData,
} from "react-router";
import { isHttpUrl } from "@dustinedwards/site-runtime/url";
import { initials } from "capsomer/behavior/avatar";
import { SiteHeader, type HeaderGroup, type HeaderSection } from "capsomer/react/site-header";
import type { Route } from "./+types/public.layout";
import type { loader as rootLoader } from "~/root";
import { getUserContext } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { testMeetingContext } from "~/lib/test-meeting-guard.server";
import { dateRange } from "~/lib/meeting-display";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { BrandFooter } from "~/components/brand-footer";
import { BrandWordmark } from "~/components/brand-wordmark";
import type { PlatformSettings } from "~/lib/data-access";
import { routeHydrates } from "@dustinedwards/site-runtime/deferred-scripts";
import { THEME_COOKIE, THEME_PREF_KEY, type Theme } from "~/lib/theme";
import { errorPageTitle, siteLabelsOf } from "~/lib/site-meta";
import { FramedErrorPage } from "~/components/framed-error-page";
import {
  MeetingsPanel,
  meetingsGroups,
  pageLink,
  type MenuMeeting,
} from "~/components/meetings-menu";
import { PAGES } from "~/lib/page-names";
import { PARENT_ORGANIZATION } from "~/lib/brand";

function menuMeeting(m: {
  slug: string;
  name: string;
  city: string | null;
  meetingStartsAt: Date | null;
  meetingEndsAt: Date | null;
  submission: string;
  status: string;
  abstractsOut: boolean;
}): MenuMeeting {
  const line = [dateRange(m.meetingStartsAt, m.meetingEndsAt), m.city]
    .filter(Boolean)
    .join(" \u00b7 ");
  return {
    slug: m.slug,
    name: m.name,
    line,
    submitOpen: m.submission === "open",
    programOut: m.status === "scheduled",
    abstractsOut: m.abstractsOut,
  };
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [{ user, isAdmin, isReviewer, isJudge, isChair, areas }, upcoming] = await Promise.all([
    getUserContext(request),
    da.editions.listUpcoming(),
  ]);
  return {
    email: user?.email ?? null,
    isAdmin,
    isReviewer,
    isJudge,
    isChair,
    isOfficer: areas.length > 0,
    // The Meetings menu leads with the next meeting.
    next: upcoming[0] ? menuMeeting(upcoming[0]) : null,
    // Set by the guard (test-meeting-guard.server.ts) on a page of a test meeting the visitor may open.
    // The words come from here so the layout's code, which every public page loads, carries none of them.
    testMeeting:
      context.get(testMeetingContext) === null
        ? null
        : ([
            "Test Meeting",
            "Nothing here is real. Only a fee marked Real Payment takes money.",
          ] as const),
  };
}

// The banner follows the address, so a client-side move to or from a test meeting's page changes it.
export const shouldRevalidate: ShouldRevalidateFunction = ({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
}) => currentUrl.pathname !== nextUrl.pathname || defaultShouldRevalidate;

const AWARDS_GROUPS: HeaderGroup[] = [
  {
    links: [pageLink(PAGES.awards), pageLink(PAGES.awardNominations), pageLink(PAGES.awardees)],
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
  isOfficer,
  next = null,
  wordmark,
  theme,
}: {
  email?: string | null;
  isAdmin?: boolean;
  isReviewer?: boolean;
  isJudge?: boolean;
  isChair?: boolean;
  isOfficer?: boolean;
  next?: MenuMeeting | null;
  wordmark?: string;
  theme: Theme | null;
}) {
  const { pathname } = useLocation();
  const hydrates = routeHydrates(useMatches());
  const sections: HeaderSection[] = [
    {
      id: "meetings",
      label: "Meetings",
      groups: meetingsGroups(next),
      panel: <MeetingsPanel next={next} />,
      panelSize: "wide",
      // The phone's sheet heads the groups as the panel heads its columns: the next meeting, Past Meetings, Branch.
      sheetLabels: "groups",
      current: isOn(pathname, meetingsGroups(next)),
    },
    {
      id: "awards",
      label: "Awards",
      groups: AWARDS_GROUPS,
      current: isOn(pathname, AWARDS_GROUPS),
    },
    {
      id: "officers",
      label: PAGES.officers.name,
      href: PAGES.officers.path,
      current: pathname.startsWith(PAGES.officers.path),
    },
  ];
  const rows = [
    { label: "My Abstracts", href: "/my/abstracts" },
    { label: "My Registrations", href: "/my/registrations" },
    ...(isReviewer ? [{ label: "My Reviews", href: "/review" }] : []),
    ...(isJudge ? [{ label: "My Judging", href: "/judging" }] : []),
    { label: "Account", href: "/account" },
    // Below Account, one entry, named for the person's senior role: an admin's covers the rest, an officer's covers
    // a meeting they also chair (its pages are in the same menu), and a chair who is neither gets their own.
    ...(isAdmin
      ? [{ label: "Admin", href: "/admin" }]
      : isOfficer
        ? [{ label: "Officer Portal", href: "/admin" }]
        : isChair
          ? [{ label: "Chair Portal", href: "/chair" }]
          : []),
  ].map((r) => ({ ...r, current: pathname.startsWith(r.href) }));
  return (
    <SiteHeader
      logo={{
        href: "/",
        label: wordmark ?? "",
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
      // The one page of its own (Branch Officers) needs no "More" heading in the phone's sheet.
      sheetLinksLabel={null}
      sheetIcons="auto"
      renderLink={routerRenderLink}
    />
  );
}

const PAGE_NAME_AT = new Map<string, string>(Object.values(PAGES).map((p) => [p.path, p.name]));

function FooterLink({ label, url }: { label: string; url: string }) {
  // An outside address is a plain link; internal paths go through the router.
  if (isHttpUrl(url)) {
    return <a href={url}>{label}</a>;
  }
  // A link to one of the public pages carries that page's own name (lib/page-names.ts), whatever the setting typed.
  return routerRenderLink({ href: url, children: PAGE_NAME_AT.get(url) ?? label });
}

function PublicFooter({ settings }: { settings: PlatformSettings | undefined }) {
  const owner = settings?.orgName || settings?.orgFullName;
  const { columns, legal } = footerColumns(settings?.footerLinks ?? [], settings?.facebookUrl);

  return (
    <footer className="cap-site-footer" data-tone="raised">
      <div className="cap-page cap-stack" data-gap="6">
        <nav className="tx-footer-columns" aria-label="Footer">
          <div className="cap-stack" data-gap="3">
            {/* Decorative wordmark; the copyright line below names the org. */}
            <span aria-hidden="true">
              <BrandFooter />
            </span>
            <p className="cap-site-footer-note">{settings?.tagline || PARENT_ORGANIZATION}</p>
          </div>
          {columns.map((column) => (
            <div key={column.heading} className="cap-stack" data-gap="3">
              <p className="strong">{column.heading}</p>
              <ul className="cap-site-footer-links" data-links="quiet" aria-label={column.heading}>
                {column.links.map((link) => (
                  <li key={`${link.label}-${link.url}`}>
                    <FooterLink label={link.label} url={link.url} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="cap-site-footer-links tx-footer-bar" data-links="quiet">
          {owner ? <span className="cap-site-footer-note">{copyright(owner)}</span> : null}
          <FooterLink label={legal.label} url={legal.url} />
        </div>
      </div>
    </footer>
  );
}

// The frame of every public page, and of the error page a public route throws, so the header and footer stay. The
// error page's header is the signed-out one.
function Frame({
  user,
  test = null,
  children,
}: {
  test?: readonly [string, string] | null;
  user?: {
    email: string | null;
    isAdmin: boolean;
    isReviewer: boolean;
    isJudge: boolean;
    isChair: boolean;
    isOfficer: boolean;
    next: MenuMeeting | null;
  };
  children: React.ReactNode;
}) {
  const rootData = useRouteLoaderData<typeof rootLoader>("root");
  const settings = rootData?.settings;

  return (
    <div className="txasm-page">
      <PublicHeader
        {...user}
        wordmark={siteLabelsOf(settings).short}
        theme={rootData?.theme ?? null}
      />
      {test ? (
        // Capsomer's banner as its own markup (banner.md), not the component: no page that is not a test meeting's
        // pays for the component's code.
        <div className="cap-page" data-test-banner>
          <div className="cap-banner" data-tone="warn" role="status">
            <div className="cap-banner-body">
              <p className="cap-banner-title">{test[0]}</p>
              <p className="cap-banner-text">{test[1]}</p>
            </div>
          </div>
        </div>
      ) : null}
      <main id="main" tabIndex={-1} className="cap-page txasm-main">
        {children}
      </main>
      <PublicFooter settings={settings} />
    </div>
  );
}

export default function PublicLayout({ loaderData }: Route.ComponentProps) {
  const { testMeeting, ...user } = loaderData;
  return (
    <Frame user={user} test={testMeeting}>
      <Outlet />
    </Frame>
  );
}

// The error page inside the frame (components/framed-error-page.tsx). React puts the title in head (WCAG 2.4.2).
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const settings = useRouteLoaderData<{ settings?: PlatformSettings }>("root")?.settings;
  return (
    <Frame>
      <title>{errorPageTitle(error, settings)}</title>
      <FramedErrorPage error={error} />
    </Frame>
  );
}
