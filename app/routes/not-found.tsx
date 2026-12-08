import { goneResponse } from "@dustinedwards/site-runtime/url";
import { GONE, SITE_NAME } from "~/lib/site-meta";
import { Link } from "capsomer/react/link";
import { ErrorPage, errorTitle } from "capsomer/react/error-page";
import homeStyles from "~/styles/home-officers.css?url";
import { legacyRedirectResponse } from "~/lib/legacy-redirects";
import type { Route } from "./+types/not-found";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

// Every path no route matches: a 301 for an address from the old WordPress site (lib/legacy-redirects.ts), a 410 for a
// path on GONE, else a 404, drawn by the public layout's ErrorBoundary
// (routes/public.layout.tsx), so the header and footer stay.
export function loader({ request }: Route.LoaderArgs): never {
  const moved = legacyRedirectResponse(new URL(request.url).pathname);
  if (moved) throw moved;
  throw goneResponse(request, GONE) ?? new Response("Not found", { status: 404 });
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
