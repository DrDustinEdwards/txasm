import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import type { Route } from "./+types/registration";
import { getDataAccess } from "~/lib/data-access";
import { pagePreviewContext } from "~/lib/preview-context";
import { pageHead, siteNameOf } from "~/lib/site-meta";
import { registrationInfo } from "~/lib/registration-info.server";
import { NoMeetingYet, RegistrationInfo } from "~/components/registration-info";

// The same for every reader, so the edge stores it (workers/app.ts); admin and Carrel writes purge it.
export const headers = () => publicPageHeaders();

// The next meeting's Registration Information, at /registration as on the old site (lib/registration-info.server.ts).
// Once it has passed, its old address (/registration-2026-spring) goes to the meeting's page (routes/registration-archive.tsx).
export async function loader({ context }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [next] = await da.editions.listUpcoming();
  if (!next) return null;
  return registrationInfo(da, await da.editions.get(next.slug), context.get(pagePreviewContext));
}

export function meta({ matches, loaderData }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/registration",
    name: loaderData ? `${loaderData.meeting.name} Registration` : "Registration Information",
    description:
      loaderData?.page?.description ||
      `Registration fees, deadlines and abstract submission for the next ${siteNameOf(matches)} meeting.`,
    search: loaderData?.page?.searchFields,
  });
}

export default function Registration({ loaderData }: Route.ComponentProps) {
  return loaderData ? <RegistrationInfo {...loaderData} /> : <NoMeetingYet />;
}
