import { useRouteLoaderData } from "react-router";
import { errorPageTitle } from "~/lib/site-meta";
import { throwNotFound } from "~/lib/not-found.server";
import { Link } from "capsomer/react/link";
import { PublicErrorPage } from "~/components/public-error-page";
import { PAGES } from "~/lib/page-names";
import type { PlatformSettings } from "~/lib/data-access";
import homeStyles from "~/styles/home-officers.css?url";
import type { Route } from "./+types/not-found";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

// Every path no route matches (lib/not-found.server.ts), drawn by this ErrorBoundary inside the public layout, so the
// header and footer stay.
export function loader({ context, request }: Route.LoaderArgs): Promise<never> {
  return throwNotFound(context, request);
}

// The loader always throws, so this component never renders; reusing one the Worker already holds keeps its size.
export { default } from "./home";

// The page drawn for every address no route matches (a 404, or a 410 for a page removed on purpose): Capsomer's error
// page, with the places a lost reader most likely wants, so the way on is not only "home".
export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const settings = useRouteLoaderData<{ settings?: PlatformSettings }>("root")?.settings;
  return (
    <>
      <title>{errorPageTitle(error, settings)}</title>
      <PublicErrorPage
        error={error}
        actions={
          <nav aria-label="Pages you may be looking for" className="page-jump">
            {[PAGES.meetings, PAGES.officers, PAGES.awards, PAGES.newsletters, PAGES.contact].map(
              (page) => (
                <Link key={page.path} to={page.path}>
                  {page.name}
                </Link>
              ),
            )}
          </nav>
        }
      />
    </>
  );
}
