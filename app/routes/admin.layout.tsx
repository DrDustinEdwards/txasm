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
import { Outlet, useLocation, useParams, useRouteLoaderData } from "react-router";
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
import { chairSteps } from "~/lib/chair-pages";
import type { OfficerArea } from "~/lib/data-access";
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
  const { user, isAdmin, isReviewer, isJudge, isChair, areas } = await getUserContext(request);
  return { email: user?.email ?? null, isAdmin, isReviewer, isJudge, isChair, areas };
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
  "All Meetings": "Meetings",
  "Chair Portal": "Chair",
  "Branch Officers": "Officers",
  "My Reviews": "Reviews",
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

// The chair pages an officer given Registrations may open without chairing the meeting (auth.server.ts
// requireRegistrations guards the same two).
const REGISTRATION_STEPS = new Set(["Registrations", "Check-In"]);

// The menu, grouped. Entries are shown by what the user already has: admins see
// meeting config, a selected meeting shows its chair tools, reviewers see their
// queue.
function adminNav(
  {
    isAdmin,
    isReviewer,
    isJudge,
    isChair,
    areas,
  }: {
    isAdmin: boolean;
    isReviewer: boolean;
    isJudge: boolean;
    isChair: boolean;
    areas: OfficerArea[];
  },
  editionId?: string,
): Entry[] {
  // An admin opens every page; an officer the pages of the areas an admin ticked for them.
  const can = (area: OfficerArea) => isAdmin || areas.includes(area);
  const when = (show: boolean, ...entries: Entry[]) => (show ? entries : []);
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
    ...when(isChair && !isAdmin, e("Meetings", "Chair Portal", "/chair", "meetings", true)),
    ...when(
      can("meetings") || can("registrations"),
      e("Meetings", "All Meetings", "/admin", "meetings", true),
    ),
    ...when(can("meetings"), e("Meetings", "New Meeting", "/admin/editions/new", "add")),
    ...when(can("awards"), e("Platform", "Awards", "/admin/awards", "award")),
    ...when(can("content"), e("Platform", "Branch Officers", "/admin/officers", "people")),
    ...when(
      can("people"),
      e("Platform", "People", "/admin/people", "people"),
      e("Platform", "Members", "/admin/members", "people"),
    ),
    ...when(
      can("content"),
      e("Platform", "Trail", "/admin/trail", "meetings"),
      e("Platform", "Documents", "/admin/documents", "document"),
    ),
    ...when(can("messages"), e("Platform", "Messages", "/admin/messages", "queue")),
    ...when(
      isAdmin,
      e("Platform", "Email Forwards", "/admin/mail", "queue"),
      e("Platform", "Settings", "/admin/settings", "settings"),
    ),
    // The reference page every person who may enter the admin area can read (requireAdminEntry), and the Media Kit beside it (same guard).
    ...when(
      isAdmin || isChair || areas.length > 0,
      e("Platform", "Features", "/admin/features", "document"),
      e("Platform", "Media Kit", "/admin/media-kit", "document"),
    ),
    ...(editionId
      ? [
          // A meeting's setup follows the areas; its roles are the admin's. A chair gets the pages they may open
          // (lib/chair-pages.ts, the one list); an officer who is not a chair gets the registration pages alone.
          ...when(can("meetings"), e("This meeting", "Overview", meeting, "overview", true)),
          ...when(
            can("registrations"),
            e("This meeting", "Fees", `${meeting}/categories`, "ticket"),
          ),
          ...when(
            can("meetings"),
            e("This meeting", "Abstract Categories", `${meeting}/abstract-categories`, "tag"),
          ),
          ...when(isAdmin, e("This meeting", "Roles", `${meeting}/roles`, "roles")),
          ...chairSteps(editionId).flatMap((group) =>
            group.steps
              .filter(
                (step) =>
                  isAdmin ||
                  isChair ||
                  (can("registrations") && REGISTRATION_STEPS.has(step.label)),
              )
              .map((step) => e("This meeting", step.label, step.to, step.icon)),
          ),
        ]
      : []),
    ...(isReviewer ? [e("Reviewing", "My Reviews", "/review", "queue")] : []),
    ...(isJudge ? [e("Reviewing", "My Judging", "/judging", "award")] : []),
  ];
}

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  const { email } = loaderData;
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
