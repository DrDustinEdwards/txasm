import { redirect } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import type { Route } from "./+types/registration-archive";
import { getDataAccess } from "~/lib/data-access";
import { pagePreviewContext } from "~/lib/preview-context";
import { pageHead } from "~/lib/site-meta";
import { editionSlugOfRegistration, registrationInfo } from "~/lib/registration-info.server";
import { RegistrationInfo } from "~/components/registration-info";
import { throwNotFound } from "~/lib/not-found.server";

export { ErrorBoundary, links } from "./not-found";

// A kept page is the same for every reader; a 404 or 410 from the not-found route is not stored.
export const headers: Route.HeadersFunction = ({ errorHeaders }) =>
  errorHeaders ? new Headers() : publicPageHeaders();

// One path segment no other route claims. /registration-2026-spring is that meeting's Registration Information, kept
// once the meeting has passed, as the old site kept them; while the meeting is the next one its page is /registration
// (a Carrel preview still renders it here). Any other segment is the not-found route's: an old address's redirect, a
// 410 or a 404.
export async function loader({ context, params, request }: Route.LoaderArgs) {
  const slug = editionSlugOfRegistration(params.page);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const edition = slug ? await da.editions.get(slug).catch(() => null) : null;
  if (!edition || edition.status === "draft") return throwNotFound(context, request);
  const preview = context.get(pagePreviewContext);
  const [next] = await da.editions.listUpcoming();
  if (next?.slug === edition.slug && !preview) throw redirect("/registration");
  const info = await registrationInfo(da, edition, preview);
  // A meeting with neither a page nor fees has nothing to keep: the old addresses for those go to the meetings list.
  if (!info.page && info.meeting.fees.length === 0) return throwNotFound(context, request);
  return { ...info, path: `/${params.page}`, past: next?.slug !== edition.slug };
}

export function meta({ matches, loaderData }: Route.MetaArgs) {
  if (!loaderData) return [];
  return pageHead(matches, {
    path: loaderData.path,
    name: `${loaderData.meeting.name} Registration`,
    description:
      loaderData.page?.description ||
      `Registration fees, deadlines and abstract submission for the ${loaderData.meeting.name}.`,
    search: loaderData.page?.searchFields,
  });
}

export default function RegistrationArchive({ loaderData }: Route.ComponentProps) {
  return <RegistrationInfo {...loaderData} />;
}
