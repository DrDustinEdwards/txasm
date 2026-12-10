// The parts of the admin area an officer can be given. Kept apart from data-access/core.ts (drizzle, the schema) so
// the admin menu and the officer form, which run in the browser, do not pull the database layer into their chunk.
export const OFFICER_AREAS = [
  "meetings",
  "registrations",
  "people",
  "awards",
  "content",
  "messages",
] as const;
export type OfficerArea = (typeof OFFICER_AREAS)[number];

export const OFFICER_AREA_NAMES: Record<OfficerArea, string> = {
  meetings: "Meetings",
  registrations: "Registrations and Payments",
  people: "Members and People",
  awards: "Awards",
  content: "Site Content",
  messages: "Messages",
};
