import { goneResponse } from "@dustinedwards/site-runtime/url";
import { GONE, SITE_NAME } from "~/lib/site-meta";
import { Link } from "capsomer/react/link";
import { ErrorPage, errorTitle } from "capsomer/react/error-page";
import homeStyles from "~/styles/home-officers.css?url";
import { awardSlugOf, legacyRedirectResponse } from "~/lib/legacy-redirects";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import type { Route } from "./+types/not-found";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

// Every path no route matches: a 301 for an address from the old WordPress site (lib/legacy-redirects.ts), a 410 for a
// path on GONE, else a 404, drawn by the public layout's ErrorBoundary
// (routes/public.layout.tsx), so the header and footer stay.
export async function loader({ context, request }: Route.LoaderArgs): Promise<never> {
  const pathname = new URL(request.url).pathname;
  const moved = legacyRedirectResponse(pathname);
  // An old "*-award" address only moves when that award (or the name it was renamed from) exists, else it is a 404.
  const slug = awardSlugOf(pathname);
  if (moved && (!slug || (await awardExists(context, slug)))) throw moved;
  throw goneResponse(request, GONE) ?? new Response("Not found", { status: 404 });
}

async function awardExists(context: Route.LoaderArgs["context"], slug: string): Promise<boolean> {
  const awards = getDataAccess(context.get(cloudflareContext).env).awards;
  return (
    (await awards.listAll()).some((a) => a.slug === slug) ||
    (await awards.renamedSlug(slug)) !== null
  );
}

// The loader always throws, so this component never renders; reusing one the Worker already holds keeps its size.
export { default } from "./home";

// The page drawn for every address no route matches (a 404, or a 410 for a page removed on purpose): Capsomer's error
// page, with the places a lost reader most likely wants, so the way on is not only "home".
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return (
    <>
      <title>{errorTitle(error, SITE_NAME)}</title>
      <ErrorPage
        error={error}
        home="/"
        as="div"
        className="ho-lost"
        actions={
          <nav aria-label="Pages you may be looking for" className="ho-jump">
            <Link to="/meetings">Meetings</Link>
            <Link to="/branch-officers">Branch officers</Link>
            <Link to="/awards">Awards</Link>
            <Link to="/newsletters">Newsletters</Link>
            <Link to="/contact">Contact</Link>
          </nav>
        }
      />
    </>
  );
}
