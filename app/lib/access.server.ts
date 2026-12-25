import { redirectDocument } from "react-router";
import { accessAdmin, accessSignInUrl } from "@dustinedwards/site-runtime/access";

// Platform admins sign in through Cloudflare Access, as on every family site.
// Chairs and reviewers are not: they are academics with their own accounts, and
// their pages share /admin with the admin-only ones. So the Access application
// covers one path, /admin/access (site-runtime's default), which sets Access's
// domain-wide cookie and comes back (accessSignInUrl and safeAdminNext from
// site-runtime ./access); requireAdmin (auth.server.ts) then checks that cookie on
// every admin request, and withAccess gives an admin their power on any other page only with it. With ACCESS_TEAM_DOMAIN or ACCESS_AUD unset nobody passes
// (fails closed); ACCESS_DEV_BYPASS="1" lets localhost in.

/**
 * Whether Access signed this request for an address on the admin roster. The caller has already found the signed-in
 * account on that roster (requireAdmin). The two addresses need not be the same one: Access signs an admin in with
 * whichever identity their browser already holds, and an admin with several addresses on the roster cannot choose it.
 */
export async function adminAccessOk(env: Env, request: Request): Promise<boolean> {
  return (await accessAdmin(request, env)) !== null;
}

/**
 * The redirect that sends an admin through Access. Access can only sign someone in on a real page load, and a link
 * followed inside the app asks for the page's data in the background (`/admin.data`), where Access never runs. So the
 * redirect makes the browser load the Access path as a document, and comes back to the page, not to its data address.
 */
export function accessSignIn(request: Request): Response {
  const url = new URL(request.url);
  url.pathname = url.pathname.replace(/\.data$/, "");
  url.searchParams.delete("_routes");
  return redirectDocument(accessSignInUrl(new Request(url)));
}
