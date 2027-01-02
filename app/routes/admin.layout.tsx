import { useAdminHelp } from "~/components/admin-help";
import { RouteAnnouncer } from "~/components/route-announcer";
import { ViewAsBanner } from "~/components/view-as-banner";
import { VIEW_AS_LABELS, VIEW_AS_PATH, VIEW_AS_ROLES } from "~/lib/view-as";
import { PRIVATE_PAGE_HEADERS } from "@dustinedwards/site-runtime/edge-cache";
import {
  Icon,
  iconAssign,
  iconAward,
  iconBanknote,
  iconBook,
  iconBuilding,
  iconCalendarClock,
  iconCard,
  iconDecide,
  iconDocument,
  iconFileCheck,
  iconGlobe,
  iconHeart,
  iconHome,
  iconIdea,
  iconImageUp,
  iconLibrary,
  iconList,
  iconMail,
  iconMegaphone,
  iconMic,
  iconOverview,
  iconPeople,
  iconQueue,
  iconReceipt,
  iconRoles,
  iconScanSearch,
  iconGraduation,
  iconScale,
  iconSend,
  iconSettings,
  iconShare,
  iconSliders,
  iconStar,
  iconTag,
  iconTicket,
  iconUser,
  iconUserCheck,
  iconAccount,
} from "capsomer/react/icons";
import { routerRenderLink } from "capsomer/react/link";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  Outlet,
  type ShouldRevalidateFunction,
  useLocation,
  useNavigate,
  useNavigation,
  useParams,
  useRouteLoaderData,
} from "react-router";
import { RouteSplash } from "capsomer/react/route-splash";
import { SPLASH_AFTER_MS, adminSplashWanted } from "~/lib/admin-splash";
import { AdminShell, type AdminEntry, type AdminShellLabels } from "capsomer/react/admin-shell";
import { readFolded, writeFolded, withFolded } from "capsomer/admin-shell-fold";
import { LazyCommandMenu, useCommandHost } from "capsomer/react/command-host";
import { navCommands, type Command } from "capsomer/react/command-menu";
import "capsomer/admin-shell.css";
import "capsomer/command-menu.css";
import "capsomer/dialog.css";
import "capsomer/listbox.css";
import "capsomer/disclosure.css";
import "capsomer/schema-form.css";
import "capsomer/repeater-field.css";
import "capsomer/route-splash.css";
import "~/styles/admin-splash.css";
import "~/styles/admin-nav.css";
import type { Route } from "./+types/admin.layout";
import type { loader as rootLoader } from "~/root";
import { getUserContext } from "~/lib/auth.server";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { FramedErrorPage } from "~/components/framed-error-page";
import { LazyTestBanner } from "~/components/test-banner-lazy";
import { BrandMark } from "~/components/brand-mark";
import { initials } from "capsomer/behavior/avatar";
import { getDataAccess, can, isChairAnywhere } from "~/lib/data-access";
import {
  NAV_FOLD_COOKIE,
  currentLinkId,
  navFor,
  phoneTabsFor,
  type NavIcon,
  type NavLink,
} from "~/lib/admin-nav";
import { errorPageTitle } from "~/lib/site-meta";
import { THEME_COOKIE, THEME_PREF_KEY } from "~/lib/theme";

// The admin and chair areas are apps: every route under this layout hydrates (root.tsx, the `hydrate` handle).
export const handle = { hydrate: true };

// Every admin and chair page is a private page: no Web Analytics beacon (site-runtime PRIVATE_PAGE_HEADERS).
export const headers = () => PRIVATE_PAGE_HEADERS;

// Admin shell, on Capsomer's AdminShell (the user variant: txasm is not one of the family's own apps, so it has no
// strip). The menu is data (lib/admin-nav.ts); this file draws it. The layout does NOT gate; each wrapped route keeps
// its own guard. Here we only read what the person holds to decide which pages to list, and the meetings they may
// open for the switcher.
export async function loader({ request, context }: Route.LoaderArgs) {
  const ctx = await getUserContext(request);
  const { user, actor, ...held } = ctx;
  let meetings: { id: string; name: string }[] = [];
  if (actor) {
    const { editions } = getDataAccess(context.get(cloudflareContext).env);
    const rows =
      can(actor, "meetings") || can(actor, "registrations")
        ? await editions.list(actor)
        : isChairAnywhere(actor)
          ? await editions.listForChair(actor)
          : [];
    meetings = rows.map((e) => ({ id: e.id, name: e.name }));
  }
  // The test meetings, named only to a person already in the admin area, so each of their pages carries the banner.
  const inArea = actor && (isChairAnywhere(actor) || held.areas.length > 0);
  const testMeetings = inArea
    ? await getDataAccess(context.get(cloudflareContext).env).testMeetings.ids()
    : [];
  return {
    email: user?.email ?? null,
    ...held,
    meetings,
    testMeetings,
    folded: readFolded(request.headers.get("cookie"), NAV_FOLD_COOKIE),
  };
}

// The banner follows the address (the meeting in it), so a client-side move between meetings keeps it right.
export const shouldRevalidate: ShouldRevalidateFunction = ({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
}) => currentUrl.pathname !== nextUrl.pathname || defaultShouldRevalidate;

// Menu glyphs: Capsomer's icon set, drawn at the menu's own size (.cap-admin-icon). One glyph per page.
const ICONS: Record<NavIcon, string> = {
  home: iconHome,
  people: iconPeople,
  members: iconCard,
  "names-to-review": iconScanSearch,
  "school-names": iconGraduation,
  officers: iconBuilding,
  documents: iconDocument,
  awards: iconAward,
  trail: iconGlobe,
  messages: iconMail,
  forwards: iconShare,
  settings: iconSettings,
  features: iconIdea,
  "media-kit": iconImageUp,
  chairs: iconLibrary,
  reviews: iconQueue,
  "judging-mine": iconStar,
  overview: iconOverview,
  planning: iconList,
  "meeting-settings": iconSliders,
  fees: iconReceipt,
  categories: iconTag,
  roles: iconRoles,
  registrations: iconTicket,
  "check-in": iconUserCheck,
  payments: iconBanknote,
  badges: iconAccount,
  reviewers: iconAssign,
  decisions: iconDecide,
  presenters: iconMic,
  judging: iconScale,
  program: iconCalendarClock,
  speakers: iconMegaphone,
  sponsors: iconHeart,
  book: iconBook,
  certificates: iconFileCheck,
  served: iconUser,
  emails: iconSend,
};

// The phone's bottom bar has room for four short words.
const TAB_LABELS: Record<string, string> = { "Chair Portal": "Chair", "Abstract Book": "Book" };

// The menu's own words, in Title Case for labels and buttons (Capsomer's default is sentence case).
const SHELL_LABELS: Partial<AdminShellLabels> = {
  collapseMenu: "Collapse Menu",
  expandMenu: "Expand Menu",
  refresh: "Refresh",
};

// Whether the loading screen shows: once a navigation to another admin page has run SPLASH_AFTER_MS (lib/admin-splash.ts).
function useAdminSplash(pathname: string): boolean {
  const navigation = useNavigation();
  const target = adminSplashWanted(navigation, pathname) ? navigation.location?.key : undefined;
  // The navigation that has run long enough; a new one (another key) waits its own SPLASH_AFTER_MS.
  const [lateKey, setLateKey] = useState<string>();
  useEffect(() => {
    if (!target) return;
    const timer = setTimeout(() => setLateKey(target), SPLASH_AFTER_MS);
    return () => clearTimeout(timer);
  }, [target]);
  return target !== undefined && lateKey === target;
}

function toEntry(link: NavLink, currentId: string | undefined): AdminEntry {
  return {
    id: link.id,
    group: link.group ?? undefined,
    label: link.label,
    href: link.href,
    icon: <Icon d={ICONS[link.icon]} className="cap-admin-icon" />,
    current: link.id === currentId,
  };
}

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  return (
    <Shell loaderData={loaderData}>
      <Outlet />
    </Shell>
  );
}

// A page that is missing, refused, or broken keeps the menu, so the person can go on. With no one signed in, or when
// the shell itself could not load, the root's plain error page shows.
export function ErrorBoundary({ error, loaderData }: Route.ErrorBoundaryProps) {
  const settings = useRouteLoaderData<typeof rootLoader>("root")?.settings;
  if (!loaderData?.email) throw error;
  return (
    <Shell loaderData={loaderData}>
      <title>{errorPageTitle(error, settings)}</title>
      <FramedErrorPage error={error} home={navFor(loaderData)[0]?.href} />
    </Shell>
  );
}

function Shell({
  loaderData,
  children,
}: Pick<Route.ComponentProps, "loaderData"> & { children: ReactNode }) {
  const { email, meetings } = loaderData;
  // What the shell calls itself: a chair, reviewer or judge is not an admin and should not be told they are in "Admin".
  const { isAdmin, isChair, isReviewer, isJudge } = loaderData;
  const area = isAdmin
    ? "Admin"
    : loaderData.areas.length > 0
      ? "Officer"
      : isChair
        ? "Chair"
        : isReviewer
          ? "Review"
          : isJudge
            ? "Judging"
            : "Admin";
  const { editionId } = useParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const rootData = useRouteLoaderData<typeof rootLoader>("root");
  const wordmark = rootData?.settings?.shortName || rootData?.settings?.orgName || "Admin";

  const splash = useAdminSplash(pathname);

  const meetingName = meetings.find((m) => m.id === editionId)?.name;
  const links = navFor(loaderData, editionId, meetingName);
  const currentId = currentLinkId(links, pathname);
  const nav = links.map((link) => toEntry(link, currentId));

  // Folded groups: the cookie's, kept in state so a click folds at once. The shell keeps the group holding the current
  // page open itself, and the open meeting's own group stays open.
  const [folded, setFolded] = useState<string[]>(loaderData.folded);

  const tabs = phoneTabsFor(links, editionId !== undefined).map((link) => ({
    ...toEntry(link, currentId),
    group: undefined,
    label: TAB_LABELS[link.label] ?? link.label,
  }));

  const commands = useMemo<Command[]>(
    () => [
      ...navCommands(
        links.map((l) => ({ id: l.id, label: l.label, href: l.href, group: l.group ?? "Pages" })),
        (href) => void navigate(href),
      ),
      ...meetings.map((m) => ({
        id: `meeting:${m.id}`,
        label: m.name,
        group: "Meetings",
        keywords: ["meeting", "switch"],
        run: () => void navigate(`/admin/editions/${m.id}`),
      })),
    ],
    // eslint-disable-next-line -- links are derived from the loader data and the open meeting
    [loaderData, editionId, navigate],
  );
  const host = useCommandHost(commands);
  const { help, tour } = useAdminHelp(currentId, editionId ?? meetings[0]?.id);

  // View As is offered to an admin, for the open meeting, or the first on the list when none is open.
  const viewing = isAdmin ? (meetings.find((m) => m.id === editionId) ?? meetings[0]) : undefined;
  const viewAs = viewing
    ? {
        appLabel: `View ${viewing.name} As`,
        appLinks: VIEW_AS_ROLES.map((role) => ({
          label: VIEW_AS_LABELS[role],
          action: VIEW_AS_PATH,
          method: "post" as const,
          fields: { intent: "start", role, editionId: viewing.id },
        })),
      }
    : {};

  const switchers = editionId
    ? [
        {
          id: "meeting",
          label: meetingName ?? "Meetings",
          name: `Switch meeting: ${meetingName ?? "none open"}`,
          groups: [
            {
              label: "Switch Meeting",
              links: meetings.map((m) => ({
                id: m.id,
                label: m.name,
                href: `/admin/editions/${m.id}`,
                current: m.id === editionId,
              })),
            },
          ],
        },
      ]
    : undefined;

  return (
    <AdminShell
      variant="user"
      title={`${wordmark} ${area.toLowerCase()}`}
      page={nav.find((n) => n.current)?.label}
      // Each admin route sets its own title (meta, pageTitle); the shell would replace it with the menu entry's name
      // after hydration, or with "admin" alone on a page the menu does not list.
      documentTitle={false}
      nav={nav}
      tabs={tabs}
      navLabel={area}
      prefKey="txasm-admin"
      logo={{
        href: "/",
        label: `${wordmark} ${area.toLowerCase()}`,
        mark: <BrandMark className="txasm-mark" />,
        wordmark: <span aria-hidden="true">{area}</span>,
      }}
      switchers={switchers}
      onSearch={() => host.setOpen(true)}
      help={help}
      themePrefKey={THEME_PREF_KEY}
      themeCookie={THEME_COOKIE}
      themeInitial={rootData?.theme ?? undefined}
      renderLink={routerRenderLink}
      labels={SHELL_LABELS}
      foldedGroups={folded}
      openGroups={meetingName ? [meetingName] : []}
      onFoldGroup={(label, isFolded) => {
        const next = withFolded(folded, label, isFolded);
        document.cookie = writeFolded(next, NAV_FOLD_COOKIE);
        setFolded(next);
      }}
      viewSite="/"
      account={
        email
          ? {
              name: email,
              initials: initials(null, email),
              signOutAction: "/signout",
              ...viewAs,
            }
          : undefined
      }
    >
      <div className="cap-admin-page">
        <ViewAsBanner />
        {editionId && loaderData.testMeetings.includes(editionId) ? <LazyTestBanner /> : null}
        <RouteAnnouncer />
        {splash ? <RouteSplash mark={{ src: "/txasm-mark.svg", alt: "" }} /> : children}
      </div>
      {tour}
      <LazyCommandMenu
        host={host}
        commands={commands}
        label="Go to a page or meeting"
        placeholder="Go to a page or meeting"
      />
    </AdminShell>
  );
}
