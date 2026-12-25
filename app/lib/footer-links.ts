// The footer's links: the admin's own (Settings), then Contact, the accessibility statement and privacy, which every
// page offers; an admin's link to the same path stands in for the standing one. The header's sections are listed
// too, but only for a reader without JavaScript (sectionLinks, in a noscript): on a phone the header's menu is a sheet
// that needs JavaScript to open, so without it the footer is how a reader reaches them.
import { PAGES } from "./page-names";

export interface FooterLink {
  label: string;
  url: string;
}

const STANDING = [PAGES.contact, PAGES.accessibility, PAGES.privacy];
const SECTIONS = [
  PAGES.meetings,
  PAGES.trail,
  PAGES.history,
  PAGES.archives,
  PAGES.sponsorship,
  PAGES.awards,
  PAGES.officers,
];

const without = (pages: readonly { name: string; path: string }[], taken: readonly FooterLink[]) =>
  pages
    .map((page) => ({ label: page.name, url: page.path }))
    .filter((link) => !taken.some((mine) => mine.url === link.url));

export function footerLinks(own: readonly FooterLink[]): FooterLink[] {
  return [...own, ...without(STANDING, own)];
}

/** The header's sections the footer does not already link, for a reader whose phone menu cannot open. */
export function sectionLinks(own: readonly FooterLink[]): FooterLink[] {
  return without(SECTIONS, own);
}
