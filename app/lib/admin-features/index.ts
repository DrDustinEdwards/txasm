import { ABSTRACT_SECTIONS } from "./abstracts";
import { JUDGING_SECTIONS } from "./judging";
import { MEETING_SECTIONS } from "./meetings";
import { MESSAGE_SECTIONS } from "./messages";
import { PEOPLE_SECTIONS } from "./people";
import { REGISTRATION_SECTIONS } from "./registration";
import type { FeatureSection } from "./types";

// What the site does, for the Features page in the admin area (routes/admin.features.tsx). KEEP THIS CURRENT: when a
// feature ships, changes or goes away, change its card here in the same pull request. Say only what the site does today,
// in words an officer who is not a developer would use; never describe work that is not live. One file per few areas
// keeps each under the 500-line limit.
export { AREA_NAMES, FEATURE_TAGS } from "./types";

export const FEATURE_SECTIONS: FeatureSection[] = [
  ...MEETING_SECTIONS,
  ...ABSTRACT_SECTIONS,
  ...REGISTRATION_SECTIONS,
  ...JUDGING_SECTIONS,
  ...PEOPLE_SECTIONS,
  ...MESSAGE_SECTIONS,
];
