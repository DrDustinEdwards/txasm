import { PAGES } from "../page-names";

// Who a card is for: the one tag it shows, and the values the filter row offers.
export const FEATURE_TAGS = ["Officers", "Chairs", "Admins", "Signed In", "Everyone"] as const;
type FeatureTag = (typeof FEATURE_TAGS)[number];

// `name` is two to five words in Title Case; `text` is one or two short sentences. `to` and `label` give the page where
// it is done, the label being the name that page gives itself.
type FeatureItem = {
  name: string;
  text: string;
  tag: FeatureTag;
} & ({ to: string; label: string } | { to?: undefined; label?: undefined });

export type FeatureSection = {
  id: string;
  title: string;
  intro: string;
  items: FeatureItem[];
};

// The names of the parts of the admin area an admin can open to an officer (Branch Officers page).
// tests/admin-features checks these against OFFICER_AREA_NAMES in the data access.
export const AREA_NAMES = {
  meetings: "Meetings",
  registrations: "Registrations and Payments",
  people: "Members and People",
  awards: "Awards",
  content: "Site Content",
  messages: "Messages",
} as const;

// A page that belongs to one meeting cannot be linked without a meeting: its card links Home, which lists them.
export const MEETINGS = { to: "/admin", label: "Home" } as const;
export const SETTINGS = { to: "/admin/settings", label: "Settings" } as const;
export const ACCOUNT = { to: "/account", label: "Account" } as const;
export const PUBLIC_PAGES = PAGES;
