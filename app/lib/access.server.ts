import { accessAdmin } from "@dustinedwards/site-runtime/access";

// Platform admins sign in through Cloudflare Access, as on every family site.
// Chairs and reviewers are not: they are academics with their own accounts, and
// their pages share /admin with the admin-only ones. So the Access application
// covers one path, /admin/access (site-runtime's default), which sets Access's
// domain-wide cookie and comes back (accessSignInUrl and safeAdminNext from
// site-runtime ./access); requireAdmin (auth.server.ts) then checks that cookie on
// every admin request. With ACCESS_TEAM_DOMAIN or ACCESS_AUD unset nobody passes
// (fails closed); ACCESS_DEV_BYPASS="1" lets localhost in.

/**
 * Whether Access signed this request for an address on the admin roster. The caller has already found the signed-in
 * account on that roster (requireAdmin). The two addresses need not be the same one: Access signs an admin in with
 * whichever identity their browser already holds, and an admin with several addresses on the roster cannot choose it.
 */
export async function adminAccessOk(env: Env, request: Request): Promise<boolean> {
  return (await accessAdmin(request, env)) !== null;
}
