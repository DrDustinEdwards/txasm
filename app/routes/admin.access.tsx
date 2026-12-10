import { isRouteErrorResponse, redirect, useRouteLoaderData } from "react-router";
import { ErrorPage } from "capsomer/react/error-page";
import { Link } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";
import { errorPageTitle } from "~/lib/site-meta";
import type { PlatformSettings } from "~/lib/data-access";
import type { Route } from "./+types/admin.access";
import { requireUser } from "~/lib/auth.server";
import { ACCESS_LOGOUT_PATH, safeAdminNext } from "@dustinedwards/site-runtime/access";
import { adminAccessOk } from "~/lib/access.server";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";

// The one path the Cloudflare Access application covers (access.server.ts).
// Access signs the admin in before this runs and sets its cookie; this sends
// them on. It never redirects without a good cookie, so a misconfigured
// application shows this refusal instead of looping.
export async function loader({ request, context }: Route.LoaderArgs) {
  await requireUser(request);
  const { env } = context.get(cloudflareContext);
  if (!(await adminAccessOk(env, request))) {
    throw new Response("Cloudflare Access did not sign you in as an admin of this site.", {
      status: 403,
    });
  }
  throw redirect(safeAdminNext(new URL(request.url).searchParams.get("next")));
}

// The loader always redirects or throws, so this never renders; a component makes the refusal below a page.
export default function AdminAccess() {
  return null;
}

// Access let someone through whose address is not on the admin roster, or its token could not be read. The page says
// so and offers Access's own sign-out, the one step that lets them sign in again with another address.
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const settings = useRouteLoaderData<{ settings?: PlatformSettings }>("root")?.settings;
  const mismatch = isRouteErrorResponse(error) && error.status === 403;
  return (
    <>
      <title>{errorPageTitle(error, settings)}</title>
      <ErrorPage
        error={error}
        home="/"
        dev={import.meta.env.DEV}
        actions={
          mismatch ? (
            <Stack gap={3}>
              <Text>
                Cloudflare signed you in with an email address that is not an admin of this site.
              </Text>
              <Text>Sign out of Cloudflare, then choose Admin again.</Text>
              <Link to={ACCESS_LOGOUT_PATH} reloadDocument>
                Sign out of Cloudflare
              </Link>
            </Stack>
          ) : undefined
        }
      />
    </>
  );
}
