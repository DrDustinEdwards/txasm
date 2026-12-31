// The footer is short: Contact and the accessibility statement, any other link the admin added in Settings, and
// Privacy beside the copyright line. The header's menus carry the sections, so a setting that names one is left out.
// Those menus need JavaScript on a phone, so the sections are listed too for a reader without it (sectionLinks, in a
// noscript).
import { PAGES } from "./page-names";

export interface FooterLink {
  label: string;
  url: string;
}

const link = (page: { name: string; path: string }): FooterLink => ({
  label: page.name,
  url: page.path,
});

const STANDING = [PAGES.contact, PAGES.accessibility].map(link);
export const sectionLinks = [
  PAGES.meetings,
  PAGES.trail,
  PAGES.history,
  PAGES.archives,
  PAGES.sponsorship,
  PAGES.awards,
  PAGES.officers,
].map(link);
export const legalLink = link(PAGES.privacy);

export function footerLinks(own: readonly FooterLink[]): FooterLink[] {
  const listed = new Set([...STANDING, ...sectionLinks, legalLink].map((l) => l.url));
  return [...STANDING, ...own.filter((l) => !listed.has(l.url))];
}
