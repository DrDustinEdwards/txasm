import { getDataAccess } from "./data-access";
import type { SiteNames } from "./email.server";

/**
 * The site's names as the platform settings hold them (admin Settings): the short name for the wordmark, mail and
 * titles, the display name and the full organization name. Empty until an admin or the seed script fills them in, so a
 * mail names the site by whichever is set.
 */
export async function siteNames(env: Env): Promise<SiteNames & { orgFullName: string }> {
  const { shortName, orgName, orgFullName } = await getDataAccess(env).settings.get();
  return { shortName, orgName, orgFullName };
}
