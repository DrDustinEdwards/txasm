// What the Features page's sections share: their types, the names of the admin areas, and the "who" lines they repeat.

type FeatureItem = {
  text: string;
  who?: string;
} & ({ to: string; label: string } | { to?: undefined; label?: undefined });

export type FeatureSection = {
  id: string;
  title: string;
  who?: string;
  items: FeatureItem[];
};

// The names of the parts of the admin area an admin can open to an officer (Branch Officers page). tests/admin-features
// checks these against OFFICER_AREA_NAMES in the data access.
export const AREA_NAMES = {
  meetings: "Meetings",
  registrations: "Registrations and Payments",
  people: "Members and People",
  awards: "Awards",
  content: "Site Content",
  messages: "Messages",
} as const;

export const officersWith = (area: keyof typeof AREA_NAMES) =>
  `Officers with the ${AREA_NAMES[area]} area, and admins`;

export const ADMINS = "Admins";
export const EVERYONE = "Anyone with an account";
export const MEETINGS = { to: "/admin", label: "All Meetings" } as const;
