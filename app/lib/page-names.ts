// One name for each public page, held here and read by the header menu, the page's h1, its <title>, its breadcrumbs,
// the awards tabs and the links to it, so a page is never called two things. Where the old txasm.org named a page, its
// name is kept (its menu: Meetings, Registration, Programs, Abstracts, Trail, Sponsorship; Awards, Award
// Nominations, Awardees; Branch Officers).

export const PAGES = {
  meetings: { name: "Meetings", path: "/meetings" },
  registration: { name: "Registration", path: "/registration" },
  // The Meetings page kept to the meetings with a program (the old site's Programs page).
  programs: { name: "Programs", path: "/meetings?has=program" },
  abstracts: { name: "Abstracts", path: "/abstracts" },
  trail: { name: "Trail", path: "/trail" },
  history: { name: "History", path: "/history" },
  archives: { name: "Archives", path: "/archives" },
  sponsorship: { name: "Sponsorship", path: "/sponsorship" },
  awards: { name: "Awards", path: "/awards" },
  awardNominations: { name: "Award Nominations", path: "/award-nominations" },
  awardees: { name: "Awardees", path: "/awardees" },
  officers: { name: "Branch Officers", path: "/branch-officers" },
  contact: { name: "Contact", path: "/contact" },
  accessibility: { name: "Accessibility Statement", path: "/accessibility" },
  privacy: { name: "Privacy", path: "/privacy" },
} as const satisfies Record<string, { name: string; path: string }>;

// The member's own pages, named once for the row of links on each of them and for the account menu.
export const MY_PAGES = [
  { href: "/my/abstracts", label: "My Abstracts" },
  { href: "/my/registrations", label: "My Registrations" },
  { href: "/my/record", label: "My Record" },
] as const;
