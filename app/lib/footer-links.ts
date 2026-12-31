// The footer's columns: the public pages by the names they carry (page-names.ts), grouped as the header groups them,
// then the Facebook group and any link the admin added in Settings, in the last column. Every section is listed, so
// a reader whose phone menu cannot open (no JavaScript) still reaches each one.
import { PAGES } from "./page-names";

export interface FooterLink {
  label: string;
  url: string;
}

export interface FooterColumn {
  heading: string;
  links: FooterLink[];
}

const column = (heading: string, ...pages: { name: string; path: string }[]): FooterColumn => ({
  heading,
  links: pages.map((page) => ({ label: page.name, url: page.path })),
});

const COLUMNS = [
  column("Attend", PAGES.meetings, PAGES.registration, PAGES.programs, PAGES.abstracts),
  column("Honors", PAGES.awards, PAGES.awardNominations, PAGES.awardees),
  column("Explore", PAGES.trail, PAGES.history, PAGES.archives, PAGES.sponsorship),
  column("Connect", PAGES.officers, PAGES.contact, PAGES.accessibility),
];

/** Privacy sits beside the copyright line, not in a column. */
const LEGAL = { label: PAGES.privacy.name, url: PAGES.privacy.path };

export function footerColumns(
  own: readonly FooterLink[],
  facebookUrl?: string | null,
): { columns: FooterColumn[]; legal: FooterLink } {
  const listed = new Set([...COLUMNS.flatMap((c) => c.links), LEGAL].map((l) => l.url));
  const extra = [
    ...(facebookUrl ? [{ label: "Facebook Group", url: facebookUrl }] : []),
    ...own.filter((link) => !listed.has(link.url)),
  ];
  return {
    columns: COLUMNS.map((c, i) =>
      i === COLUMNS.length - 1 ? { ...c, links: [...c.links, ...extra] } : c,
    ),
    legal: LEGAL,
  };
}
