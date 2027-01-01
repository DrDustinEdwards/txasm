// The brand's values: the logo's color, which is design, and the organization facts the platform settings hold.

import {
  DEFAULT_PARENT_ORG_NAME,
  DEFAULT_PARENT_ORG_URL,
  DEFAULT_STATE_CODE,
  DEFAULT_STATE_NAME,
} from "./vocab";

/** The logo's navy, also the manifest's theme color. */
export const BRAND_NAVY = "#002868";

// The society the branch belongs to and the branch's state. One site-wide setting, the same for every request, so they
// are live bindings: read them where they are used, never copy them into a module-level constant.
export let PARENT_ORGANIZATION = DEFAULT_PARENT_ORG_NAME;
export let PARENT_ORGANIZATION_URL = DEFAULT_PARENT_ORG_URL;
export let STATE_NAME = DEFAULT_STATE_NAME;
export let STATE_CODE = DEFAULT_STATE_CODE;

export function setOrganization(settings: {
  parentOrgName: string;
  parentOrgUrl: string;
  stateName: string;
  stateCode: string;
}): void {
  PARENT_ORGANIZATION = settings.parentOrgName;
  PARENT_ORGANIZATION_URL = settings.parentOrgUrl;
  STATE_NAME = settings.stateName;
  STATE_CODE = settings.stateCode;
}
