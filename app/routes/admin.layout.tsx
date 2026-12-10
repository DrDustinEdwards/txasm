import { RouteAnnouncer } from "~/components/route-announcer";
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
  iconListOrdered,
  iconMail,
  iconMegaphone,
  iconMic,
  iconOverview,
  iconPeople,
  iconQueue,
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
  iconTrophy,
  iconUser,
  iconUserCheck,
  iconAccount,
} from "capsomer/react/icons";
import { routerRenderLink } from "capsomer/react/link";
import { useCallback, useMemo, useState } from "react";
import {
  Outlet,
  type ShouldRevalidateFunction,
  useLocation,
  useNavigate,
  useParams,
  useRouteLoaderData,
} from "react-router";
import { AdminShell, type AdminEntry } from "capsomer/react/admin-shell";
import { LazyCommandMenu, useCommandHost } from "capsomer/react/command-host";
import { navCommands, type Command } from "capsomer/react/command-menu";
// compact cards, and the settings page's schema form and repeater.
import "capsomer/admin-shell.css";
import "capsomer/command-menu.css";
import "capsomer/dialog.css";
import "capsomer/listbox.css";
import "capsomer/disclosure.css";
import "capsomer/schema-form.css";
import "capsomer/repeater-field.css";
import "~/styles/admin-nav.css";
import type { Route } from "./+types/admin.layout";
import type { loader as rootLoader } from "~/root";
import { getUserContext } from "~/lib/auth.server";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { LazyTestBanner } from "~/components/test-banner-lazy";
import { BrandMark } from "~/components/brand-mark";
import { NavGroupToggles, readFolded, writeFolded } from "~/components/nav-group-toggles";
import { initials } from "capsomer/behavior/avatar";
import { getDataAccess, can } from "~/lib/data-access";
import { navFor, phoneTabsFor, type NavIcon, type NavLink } from "~/lib/admin-nav";
import { THEME_COOKIE, THEME_PREF_KEY } from "~/lib/theme";

// The admin and chair areas are apps: every route under this layout hydrates (root.tsx, the `hydrate` handle).
export const handle = { hydrate: true };

// Every admin and chair page is a private page: no Web Analytics beacon (site-runtime PRIVATE_PAGE_HEADERS).
export const headers = () => PRIVATE_PAGE_HEADERS;

// Admin shell, on Capsomer's AdminShell (the user variant: txasm is not one of the family's own apps, so it has no
// strip). The menu is data (lib/admin-nav.ts); this file draws it. The layout does NOT gate; each wrapped route keeps
// its own guard. Here we only read what the person holds to decide which pages to list, and the meetings they may
// open for the switcher.
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const ctx = await getUserContext(request);
  const { user, actor, ...held } = ctx;
  let meetings: { id: string; name: string }[] = [];
  if (actor && params.editionId) {
    const { editions } = getDataAccess(context.get(cloudflareContext).env);
    const rows =
      can(actor, "meetings") || can(actor, "registrations")
        ? await editions.list(actor)
        : held.isChair
          ? await editions.listForChair(actor)
          : [];
    meetings = rows.map((e) => ({ id: e.id, name: e.name }));
  }
  // The test meetings, named only to a person already in the admin area, so each of their pages carries the banner.
  const inArea = held.isAdmin || held.isChair || held.areas.length > 0;
  const testMeetings = inArea
    ? await getDataAccess(context.get(cloudflareContext).env).testMeetings.ids()
    : [];
  return {
    email: user?.email ?? null,
    ...held,
    meetings,
    testMeetings,
    folded: readFolded(request.headers.get("cookie")),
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
  "meeting-settings": iconSliders,
  fees: iconBanknote,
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
  rubric: iconListOrdered,
  results: iconTrophy,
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

function toEntry(link: NavLink, pathname: string): AdminEntry {
  return {
    id: link.id,
    group: link.group ?? undefined,
    label: link.label,
    href: link.href,
    icon: <Icon d={ICONS[link.icon]} className="cap-admin-icon" />,
    current: pathname === link.href || (!link.end && pathname.startsWith(`${link.href}/`)),
  };
}

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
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

  const meetingName = meetings.find((m) => m.id === editionId)?.name;
  const links = navFor(loaderData, editionId, meetingName);
  const nav = links.map((link) => toEntry(link, pathname));

  // Folded groups: the cookie's, kept in state so a click folds at once. A group holding the current page stays open.
  const [folded, setFolded] = useState<string[]>(loaderData.folded);
  const onFold = useCallback((label: string) => {
    setFolded((now) => {
      const next = now.includes(label) ? now.filter((l) => l !== label) : [...now, label];
      document.cookie = writeFolded(next);
      return next;
    });
  }, []);
  const currentGroups = new Set(nav.filter((e) => e.current).map((e) => e.group));
  const hidden = nav
    .filter((e) => e.group && folded.includes(e.group) && !currentGroups.has(e.group))
    .map((e) => e.href);
  // A folded group's links carry data-folded, which css/admin-nav.css hides in the open menu (and only there: the
  // phone's sheet and bar keep every page). Set on the server's render too, so nothing moves when the page hydrates.
  const folds = new Set(hidden);
  const renderLink = (props: Parameters<typeof routerRenderLink>[0]) =>
    routerRenderLink(
      folds.has(props.href) ? ({ ...props, "data-folded": "" } as typeof props) : props,
    );
  const groupsSignature = [...new Set(nav.map((e) => e.group))].join("|");

  const tabs = phoneTabsFor(links, editionId !== undefined).map((link) => ({
    ...toEntry(link, pathname),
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
      themePrefKey={THEME_PREF_KEY}
      themeCookie={THEME_COOKIE}
      themeInitial={rootData?.theme ?? undefined}
      renderLink={renderLink}
      viewSite="/"
      account={
        email
          ? {
              name: email,
              initials: initials(null, email),
              signOutAction: "/signout",
            }
          : undefined
      }
    >
      <NavGroupToggles
        folded={folded}
        onFold={onFold}
        skip={meetingName ? [meetingName] : []}
        signature={groupsSignature}
      />
      <div className="cap-admin-page">
        {editionId && loaderData.testMeetings.includes(editionId) ? <LazyTestBanner /> : null}
        <RouteAnnouncer />
        <Outlet />
      </div>
      <LazyCommandMenu
        host={host}
        commands={commands}
        label="Go to a page or meeting"
        placeholder="Go to a page or meeting"
      />
    </AdminShell>
  );
}
