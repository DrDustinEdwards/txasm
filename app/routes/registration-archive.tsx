import { redirect } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import type { Route } from "./+types/registration-archive";
import { getDataAccess, NotFoundError } from "~/lib/data-access";
import { pagePreviewContext } from "~/lib/preview-context";
import { pageHead } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { editionSlugOfRegistration, registrationInfo } from "~/lib/registration-info.server";
import { RegistrationInfo } from "~/components/registration-info";
import { throwNotFound } from "~/lib/not-found.server";

export { ErrorBoundary, links } from "./not-found";

// A kept page is the same for every reader; a 404 or 410 from the not-found route is not stored.
export const headers: Route.HeadersFunction = ({ errorHeaders }) =>
  errorHeaders ? new Headers() : publicPageHeaders();

// One path segment no other route claims. /registration-2026-spring, a past meeting's Registration Information on the
// old site, goes to that meeting's page: its fees, deadlines and hotel ended with the meeting, and the meeting page
// holds everything still worth reading (Dustin, 2026-12-09). While the meeting is the next one its page is
// /registration, and a Carrel preview of the page still renders here. Any other segment is the not-found route's: an
// old address's redirect, a 410 or a 404.
export async function loader({ context, params, request }: Route.LoaderArgs) {
  const slug = editionSlugOfRegistration(params.page);
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  // Only a missing meeting is a 404: a fault reading it (D1 down) is the error page's, not a page that does not exist.
  const edition = slug
    ? await da.editions.get(slug).catch((error: unknown) => {
        if (error instanceof NotFoundError) return null;
        throw error;
      })
    : null;
  if (!edition || edition.status === "draft") return throwNotFound(context, request);
  const preview = context.get(pagePreviewContext);
  if (preview) {
    const info = await registrationInfo(da, env, edition, preview);
    return { ...info, path: `/${params.page}` };
  }
  const [next] = await da.editions.listUpcoming();
  throw redirect(next?.slug === edition.slug ? "/registration" : `/meetings/${edition.slug}`, 301);
}

export function meta({ matches, loaderData }: Route.MetaArgs) {
  if (!loaderData) return [];
  return pageHead(matches, {
    path: loaderData.path,
    name: PAGES.registration.name,
    description:
      loaderData.page?.description ||
      `Registration fees, deadlines, and abstract submission for the ${loaderData.meeting.name}.`,
    search: loaderData.page?.searchFields,
  });
}

export default function RegistrationArchive({ loaderData }: Route.ComponentProps) {
  return <RegistrationInfo {...loaderData} />;
}
