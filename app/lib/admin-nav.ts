// The admin area's navigation as data, in one place: every page a person can reach from the menu, the group it sits
// in, the icon it wears, who may see it and how early it belongs on a phone's bottom bar. The layout reads this and
// nothing else, so a new page is one line here. Pure (no data or server imports): tests/admin-nav.test.ts runs it for
// every kind of person.
import { OFFICER_AREAS, type OfficerArea } from "./data-access/core";

/** The keys of the icon table in routes/admin.layout.tsx; no two entries in this file share one. */
export type NavIcon =
  | "home"
  | "people"
  | "members"
  | "names-to-review"
  | "school-names"
  | "officers"
  | "documents"
  | "awards"
  | "trail"
  | "messages"
  | "forwards"
  | "settings"
  | "features"
  | "chairs"
  | "reviews"
  | "judging-mine"
  | "overview"
  | "meeting-settings"
  | "fees"
  | "categories"
  | "roles"
  | "registrations"
  | "check-in"
  | "badges"
  | "reviewers"
  | "decisions"
  | "presenters"
  | "judging"
  | "rubric"
  | "results"
  | "program"
  | "speakers"
  | "sponsors"
  | "book"
  | "certificates"
  | "served"
  | "emails";

/** What a person holds, as the layout's loader reads it from their grants. */
export interface NavWho {
  isAdmin: boolean;
  isReviewer: boolean;
  isJudge: boolean;
  /** A chair of any meeting (an admin counts). */
  isChair: boolean;
  /** The officer areas an admin gave them. */
  areas: readonly OfficerArea[];
  /** The meetings they chair by a grant (an admin chairs every meeting and is told apart by isAdmin). */
  chairOf: readonly string[];
}

type Rule =
  | { admin: true }
  | { area: OfficerArea }
  | { anyArea: readonly OfficerArea[] }
  | { chair: true }
  | { registrations: true }
  | { entry: true }
  | { reviewer: true }
  | { judge: true }
  | { chairNotAdmin: true };

/** The group name that stands for the open meeting's own name. */
const MEETING_GROUP = "@meeting";

interface Item {
  id: string;
  group: string | null;
  label: string;
  href: (editionId: string) => string;
  icon: NavIcon;
  rule: Rule;
  /** Current only on its own address (an overview, a home), not on the pages under it. */
  end?: boolean;
  /** Where it falls on the phone's bottom bar: the four lowest ranks a person may see are shown. */
  rank: number;
}

const fixed = (href: string) => () => href;
const at = (path: string) => (id: string) => `/admin/editions/${id}${path}`;

// Outside a meeting: the platform, grouped by what the pages are for.
const PLATFORM: Item[] = [
  {
    id: "chair",
    group: null,
    label: "Chair Portal",
    href: fixed("/chair"),
    icon: "chairs",
    rule: { chairNotAdmin: true },
    end: true,
    rank: 1,
  },
  {
    id: "home",
    group: null,
    label: "Home",
    href: fixed("/admin"),
    icon: "home",
    rule: { anyArea: OFFICER_AREAS },
    end: true,
    rank: 1,
  },
  {
    id: "people",
    group: "People",
    label: "People",
    href: fixed("/admin/people"),
    icon: "people",
    rule: { area: "people" },
    rank: 2,
  },
  {
    id: "members",
    group: "People",
    label: "Members",
    href: fixed("/admin/members"),
    icon: "members",
    rule: { area: "people" },
    rank: 4,
  },
  {
    id: "names-to-review",
    group: "People",
    label: "Names to Review",
    href: fixed("/admin/people/review"),
    icon: "names-to-review",
    rule: { area: "people" },
    rank: 13,
  },
  {
    id: "school-names",
    group: "People",
    label: "School Names",
    href: fixed("/admin/people/schools"),
    icon: "school-names",
    rule: { area: "people" },
    rank: 14,
  },
  {
    id: "officers",
    group: "People",
    label: "Branch Officers",
    href: fixed("/admin/officers"),
    icon: "officers",
    rule: { area: "content" },
    rank: 8,
  },
  {
    id: "documents",
    group: "Content",
    label: "Documents",
    href: fixed("/admin/documents"),
    icon: "documents",
    rule: { area: "content" },
    rank: 5,
  },
  {
    id: "awards",
    group: "Content",
    label: "Awards",
    href: fixed("/admin/awards"),
    icon: "awards",
    rule: { area: "awards" },
    rank: 6,
  },
  {
    id: "trail",
    group: "Content",
    label: "Trail",
    href: fixed("/admin/trail"),
    icon: "trail",
    rule: { area: "content" },
    rank: 9,
  },
  {
    id: "messages",
    group: "Mail",
    label: "Messages",
    href: fixed("/admin/messages"),
    icon: "messages",
    rule: { area: "messages" },
    rank: 3,
  },
  {
    id: "forwards",
    group: "Mail",
    label: "Email Forwards",
    href: fixed("/admin/mail"),
    icon: "forwards",
    rule: { admin: true },
    rank: 10,
  },
  {
    id: "settings",
    group: "Site Setup",
    label: "Settings",
    href: fixed("/admin/settings"),
    icon: "settings",
    rule: { admin: true },
    rank: 11,
  },
  {
    id: "features",
    group: "Site Setup",
    label: "Features",
    href: fixed("/admin/features"),
    icon: "features",
    rule: { entry: true },
    rank: 12,
  },
  {
    id: "my-reviews",
    group: "Reviewing",
    label: "My Reviews",
    href: fixed("/review"),
    icon: "reviews",
    rule: { reviewer: true },
    rank: 2,
  },
  {
    id: "my-judging",
    group: "Reviewing",
    label: "My Judging",
    href: fixed("/judging"),
    icon: "judging-mine",
    rule: { judge: true },
    rank: 3,
  },
];

// Inside a meeting, by the phase of running it. The labels are the names the pages give themselves.
const MEETING: Item[] = [
  {
    id: "overview",
    group: MEETING_GROUP,
    label: "Overview",
    href: at(""),
    icon: "overview",
    rule: { entry: true },
    end: true,
    rank: 1,
  },
  {
    id: "settings",
    group: "Setup",
    label: "Settings",
    href: at("/settings"),
    icon: "meeting-settings",
    rule: { area: "meetings" },
    rank: 20,
  },
  {
    id: "fees",
    group: "Setup",
    label: "Fees",
    href: at("/categories"),
    icon: "fees",
    rule: { area: "registrations" },
    rank: 8,
  },
  {
    id: "categories",
    group: "Setup",
    label: "Abstract Categories",
    href: at("/abstract-categories"),
    icon: "categories",
    rule: { area: "meetings" },
    rank: 21,
  },
  {
    id: "roles",
    group: "Setup",
    label: "Roles",
    href: at("/roles"),
    icon: "roles",
    rule: { admin: true },
    rank: 22,
  },
  {
    id: "registrations",
    group: "Registration",
    label: "Registrations",
    href: at("/registrations"),
    icon: "registrations",
    rule: { registrations: true },
    rank: 2,
  },
  {
    id: "check-in",
    group: "Registration",
    label: "Check-In",
    href: at("/check-in"),
    icon: "check-in",
    rule: { registrations: true },
    rank: 3,
  },
  {
    id: "badges",
    group: "Registration",
    label: "Badges",
    href: at("/badges"),
    icon: "badges",
    rule: { registrations: true },
    rank: 9,
  },
  {
    id: "reviewers",
    group: "Abstracts",
    label: "Reviewers",
    href: at("/review"),
    icon: "reviewers",
    rule: { chair: true },
    rank: 4,
  },
  {
    id: "decisions",
    group: "Abstracts",
    label: "Decisions",
    href: at("/decisions"),
    icon: "decisions",
    rule: { chair: true },
    rank: 5,
  },
  {
    id: "presenters",
    group: "Abstracts",
    label: "Presenters",
    href: at("/presenters"),
    icon: "presenters",
    rule: { chair: true },
    rank: 10,
  },
  {
    id: "judging",
    group: "Abstracts",
    label: "Judging",
    href: at("/judging"),
    icon: "judging",
    rule: { chair: true },
    rank: 7,
  },
  {
    id: "rubric",
    group: "Abstracts",
    label: "Judging Rubric",
    href: at("/judging/rubric"),
    icon: "rubric",
    rule: { chair: true },
    rank: 11,
  },
  {
    id: "results",
    group: "Abstracts",
    label: "Judging Results",
    href: at("/judging/results"),
    icon: "results",
    rule: { chair: true },
    rank: 12,
  },
  {
    id: "program",
    group: "Program",
    label: "Program",
    href: at("/program"),
    icon: "program",
    rule: { chair: true },
    rank: 6,
  },
  {
    id: "speakers",
    group: "Program",
    label: "Speakers",
    href: at("/speakers"),
    icon: "speakers",
    rule: { chair: true },
    rank: 13,
  },
  {
    id: "sponsors",
    group: "Program",
    label: "Sponsors",
    href: at("/sponsors"),
    icon: "sponsors",
    rule: { chair: true },
    rank: 14,
  },
  {
    id: "book",
    group: "Program",
    label: "Abstract Book",
    href: at("/book"),
    icon: "book",
    rule: { chair: true },
    rank: 15,
  },
  {
    id: "certificates",
    group: "Program",
    label: "Certificates",
    href: at("/certificates"),
    icon: "certificates",
    rule: { chair: true },
    rank: 16,
  },
  {
    id: "served",
    group: "Program",
    label: "Who Served",
    href: at("/people"),
    icon: "served",
    rule: { chair: true },
    rank: 17,
  },
  {
    id: "emails",
    group: "Communication",
    label: "Emails",
    href: at("/emails"),
    icon: "emails",
    rule: { chair: true },
    rank: 18,
  },
];

export const PLATFORM_ITEMS = PLATFORM;
export const MEETING_ITEMS = MEETING;

/** Whether this person may open a meeting's page by the rule (the same checks the routes make, in auth.server.ts). */
function allowed(who: NavWho, rule: Rule, editionId?: string): boolean {
  const can = (area: OfficerArea) => who.isAdmin || who.areas.includes(area);
  const chairs = who.isAdmin || (editionId !== undefined && who.chairOf.includes(editionId));
  if ("admin" in rule) return who.isAdmin;
  if ("area" in rule) return can(rule.area);
  if ("anyArea" in rule) return who.isAdmin || rule.anyArea.some(can);
  if ("chair" in rule) return chairs;
  if ("registrations" in rule) return chairs || can("registrations");
  // Any person the admin area lets in (requireAdminEntry), and for a meeting its overview: whoever may read it.
  if ("entry" in rule) {
    return editionId === undefined
      ? who.isAdmin || who.isChair || who.areas.length > 0
      : chairs || can("meetings") || can("registrations");
  }
  if ("reviewer" in rule) return who.isReviewer;
  if ("judge" in rule) return who.isJudge;
  return who.isChair && !who.isAdmin;
}

export interface NavLink {
  id: string;
  group: string | null;
  label: string;
  href: string;
  icon: NavIcon;
  end: boolean;
  rank: number;
}

/**
 * The menu this person sees: the platform's pages, and when a meeting is open its pages after them. A group stays
 * together in the order written above; a page appears only when the person may open it.
 */
export function navFor(who: NavWho, editionId?: string, meetingName?: string): NavLink[] {
  const link = (kind: "platform" | "meeting", item: Item, id: string): NavLink => ({
    id: `${kind}:${item.id}`,
    group: item.group === MEETING_GROUP ? (meetingName ?? "This Meeting") : item.group,
    label: item.label,
    href: item.href(id),
    icon: item.icon,
    end: item.end ?? false,
    rank: item.rank,
  });
  const platform = PLATFORM.filter((item) => allowed(who, item.rule)).map((item) =>
    link("platform", item, ""),
  );
  if (editionId === undefined) return platform;
  const meeting = MEETING.filter((item) => allowed(who, item.rule, editionId)).map((item) =>
    link("meeting", item, editionId),
  );
  // The way home stays at the top, the open meeting's phases follow it, and the rest of the platform comes after.
  return [
    ...platform.filter((l) => l.group === null),
    ...meeting,
    ...platform.filter((l) => l.group !== null),
  ];
}

/** The four pages for a phone's bottom bar: the ones used most where the person is, in that order of use. */
export function phoneTabsFor(links: readonly NavLink[], inMeeting: boolean): NavLink[] {
  const pool = links.filter((l) => l.id.startsWith(inMeeting ? "meeting:" : "platform:"));
  return [...pool].sort((a, b) => a.rank - b.rank).slice(0, 4);
}
