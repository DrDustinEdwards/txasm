// The footer's links: the admin's own (Settings), then the pages every page offers. Those include the header's sections
// (public.layout.tsx, components/meetings-menu.tsx), because on a phone the header's menu is a sheet that needs
// JavaScript to open: without it, the footer is how a reader reaches them. An admin's link to the same path stands in for
// the standing one.
import { PAGES } from "./page-names";

interface FooterLink {
  label: string;
  url: string;
}

const STANDING = [
  PAGES.meetings,
  PAGES.newsletters,
  PAGES.trail,
  PAGES.sponsorship,
  PAGES.awards,
  PAGES.officers,
  PAGES.contact,
  PAGES.accessibility,
  PAGES.privacy,
];

export function footerLinks(own: readonly FooterLink[]): FooterLink[] {
  const standing = STANDING.map((page) => ({ label: page.name, url: page.path })).filter(
    (link) => !own.some((mine) => mine.url === link.url),
  );
  return [...own, ...standing];
}
