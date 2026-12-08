import { RouteAnnouncer } from "~/components/route-announcer";
import { PRIVATE_PAGE_HEADERS } from "@dustinedwards/site-runtime/edge-cache";
import {
  Icon,
  iconAdd,
  iconAssign,
  iconAward,
  iconBook,
  iconCalendar,
  iconClock,
  iconDecide,
  iconDocument,
  iconOverview,
  iconPeople,
  iconQueue,
  iconRoles,
  iconSettings,
  iconTag,
  iconTicket,
} from "capsomer/react/icons";
import { routerRenderLink } from "capsomer/react/link";
import { Outlet, useLocation, useMatches, useParams, useRouteLoaderData } from "react-router";
import { AdminShell, type AdminEntry } from "capsomer/react/admin-shell";
// compact cards, and the settings page's schema form and repeater.
import "capsomer/admin-shell.css";
import "capsomer/disclosure.css";
import "capsomer/schema-form.css";
import "capsomer/repeater-field.css";
import type { Route } from "./+types/admin.layout";
import type { loader as rootLoader } from "~/root";
import { getUserContext } from "~/lib/auth.server";
import { BrandMark } from "~/components/brand-mark";
import { initials } from "capsomer/behavior/avatar";
import { THEME_COOKIE, THEME_PREF_KEY } from "~/lib/theme";

// The admin and chair areas are apps: every route under this layout hydrates (root.tsx, the `hydrate` handle).
export const handle = { hydrate: true };

// Every admin and chair page is a private page: no Web Analytics beacon (site-runtime PRIVATE_PAGE_HEADERS).
export const headers = () => PRIVATE_PAGE_HEADERS;

// Admin shell, on Capsomer's AdminShell (the user variant: txasm is not one of
// the family's own apps, so it has no strip). The shell titles the tab
// "<menu entry> · TXASM admin", the family's one convention. This layout does NOT gate; each
// wrapped route keeps its own requireAdmin or requireChair. Here we only read
// the existing user context to decide which menu entries to show, and the
// active meeting name for the page.
export async function loader({ request }: Route.LoaderArgs) {
  const { user, isAdmin, isReviewer, isJudge, isChair } = await getUserContext(request);
  return { email: user?.email ?? null, isAdmin, isReviewer, isJudge, isChair };
}

interface MatchData {
  edition?: { name?: string };
}

// The active meeting name comes from whichever matched admin route already loads
// an edition, so the page reflects context without a new query.
function useActiveMeetingName(): string | null {
  const matches = useMatches();
  for (const match of matches) {
    const data = match.loaderData as MatchData | undefined;
    if (data?.edition?.name) return data.edition.name;
  }
  return null;
}

type Entry = AdminEntry & { end?: boolean };

// Menu glyphs: Capsomer's icon set, drawn at the menu's own size (.cap-admin-icon).
const ICONS = {
  meetings: iconCalendar,
  add: iconAdd,
  award: iconAward,
  people: iconPeople,
  document: iconDocument,
  settings: iconSettings,
  overview: iconOverview,
  ticket: iconTicket,
  tag: iconTag,
  roles: iconRoles,
  assign: iconAssign,
  decide: iconDecide,
  program: iconClock,
  book: iconBook,
  queue: iconQueue,
} as const;

// The phone's bottom bar: at most four of the pages a person reaches first, under one-word
// labels so none crowds or wraps; every page stays in the header's sheet (Capsomer's admin-shell:
// "up to five ... and no More, because the menu button opens the full list").
const TAB_LABELS: Record<string, string> = {
  "All meetings": "Meetings",
  "Chair tools": "Chair",
  "Branch officers": "Officers",
  "My review queue": "Reviews",
};
function phoneTabs(nav: AdminEntry[], editionId?: string): AdminEntry[] {
  const meeting = `/admin/editions/${editionId}`;
  const wanted = editionId
    ? ["/admin", "/chair", meeting, `${meeting}/decisions`, `${meeting}/program`, "/review"]
    : ["/admin", "/chair", "/admin/awards", "/admin/officers", "/admin/documents", "/review"];
  return wanted
    .map((href) => nav.find((n) => n.href === href))
    .filter((n): n is AdminEntry => n !== undefined)
    .slice(0, 4)
    .map(({ group: _group, ...n }) => ({ ...n, label: TAB_LABELS[n.label] ?? n.label }));
}

// The menu, grouped. Entries are shown by what the user already has: admins see
// meeting config, a selected meeting shows its chair tools, reviewers see their
// queue.
function adminNav(
  {
    isAdmin,
    isReviewer,
    isJudge,
    isChair,
  }: { isAdmin: boolean; isReviewer: boolean; isJudge: boolean; isChair: boolean },
  editionId?: string,
): Entry[] {
  const e = (
    group: string,
    label: string,
    href: string,
    icon: keyof typeof ICONS,
    end = false,
  ): Entry => ({
    id: href,
    group,
    label,
    href,
    icon: <Icon d={ICONS[icon]} className="cap-admin-icon" />,
    end,
  });
  const meeting = `/admin/editions/${editionId}`;
  return [
    ...(isChair && !isAdmin ? [e("Meetings", "Chair tools", "/chair", "meetings", true)] : []),
    ...(isAdmin
      ? [
          e("Meetings", "All meetings", "/admin", "meetings", true),
          e("Meetings", "New meeting", "/admin/editions/new", "add"),
          e("Platform", "Awards", "/admin/awards", "award"),
          e("Platform", "Branch officers", "/admin/officers", "people"),
          e("Platform", "People", "/admin/people", "people"),
          e("Platform", "Members", "/admin/members", "people"),
          e("Platform", "Trail", "/admin/trail", "meetings"),
          e("Platform", "Documents", "/admin/documents", "document"),
          e("Platform", "Messages", "/admin/messages", "queue"),
          e("Platform", "Settings", "/admin/settings", "settings"),
        ]
      : []),
    ...(editionId
      ? [
          // The meeting's settings are the admin's; a chair gets the pages they may open.
          ...(isAdmin
            ? [
                e("This meeting", "Overview", meeting, "overview", true),
                e("This meeting", "Registration fees", `${meeting}/categories`, "ticket"),
              ]
            : []),
          e("This meeting", "Registrations", `${meeting}/registrations`, "people"),
          ...(isAdmin
            ? [
                e("This meeting", "Abstract categories", `${meeting}/abstract-categories`, "tag"),
                e("This meeting", "Chairs, reviewers and judges", `${meeting}/roles`, "roles"),
              ]
            : []),
          e("This meeting", "Who served", `${meeting}/people`, "people"),
          e("This meeting", "Assign reviewers", `${meeting}/review`, "assign"),
          e("This meeting", "Decisions", `${meeting}/decisions`, "decide"),
          e("This meeting", "Student award judging", `${meeting}/judging`, "award"),
          e("This meeting", "Program", `${meeting}/program`, "program"),
          e("This meeting", "Abstract book", `${meeting}/book`, "book"),
          e("This meeting", "Invited speakers", `${meeting}/speakers`, "people"),
          e("This meeting", "Sponsors", `${meeting}/sponsors`, "award"),
        ]
      : []),
    ...(isReviewer ? [e("Reviewing", "My review queue", "/review", "queue")] : []),
    ...(isJudge ? [e("Reviewing", "My judging", "/judging", "award")] : []),
  ];
}

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  const { email } = loaderData;
  // What the shell calls itself: a chair, reviewer or judge is not an admin and should not be told they are in "Admin".
  const { isAdmin, isChair, isReviewer, isJudge } = loaderData;
  const area = isAdmin
    ? "Admin"
    : isChair
      ? "Chair"
      : isReviewer
        ? "Review"
        : isJudge
          ? "Judging"
          : "Admin";
  const { editionId } = useParams();
  const { pathname } = useLocation();
  const meetingName = useActiveMeetingName();
  const rootData = useRouteLoaderData<typeof rootLoader>("root");
  const wordmark = rootData?.settings?.shortName || "TXASM";
  const nav = adminNav(loaderData, editionId).map(({ end, ...entry }) => ({
    ...entry,
    current: pathname === entry.href || (!end && pathname.startsWith(`${entry.href}/`)),
  }));

  return (
    <AdminShell
      variant="user"
      title={`${wordmark} ${area.toLowerCase()}`}
      page={nav.find((n) => n.current)?.label}
      // Each admin route sets its own title (meta, pageTitle); the shell would replace it with the menu entry's name
      // after hydration, or with "admin" alone on a page the menu does not list.
      documentTitle={false}
      nav={nav}
      tabs={phoneTabs(nav, editionId)}
      navLabel={area}
      prefKey="txasm-admin"
      logo={{
        href: "/",
        label: `${wordmark} ${area.toLowerCase()}`,
        mark: <BrandMark className="txasm-mark" />,
        wordmark: <span aria-hidden="true">{area}</span>,
      }}
      status={meetingName ? <span className="txasm-meeting">{meetingName}</span> : undefined}
      themePrefKey={THEME_PREF_KEY}
      themeCookie={THEME_COOKIE}
      themeInitial={rootData?.theme ?? undefined}
      renderLink={routerRenderLink}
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
      <div className="cap-admin-page">
        <RouteAnnouncer />
        <Outlet />
      </div>
    </AdminShell>
  );
}
