import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import type { Route } from "./+types/registration";
import { getDataAccess } from "~/lib/data-access";
import { pagePreviewContext } from "~/lib/preview-context";
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import { meetingLd, pageHead, siteLabels, siteNameOf } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { registrationInfo } from "~/lib/registration-info.server";
import { NoMeetingYet, RegistrationInfo } from "~/components/registration-info";

// The same for every reader, so the edge stores it (workers/app.ts); admin and Carrel writes purge it.
export const headers = () => publicPageHeaders();

// The next meeting's Registration Information, at /registration as on the old site (lib/registration-info.server.ts).
// Once it has passed, its old address (/registration-2026-spring) goes to the meeting's page (routes/registration-archive.tsx).
export async function loader({ context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const [next] = await da.editions.listUpcoming();
  if (!next) return null;
  return registrationInfo(
    da,
    env,
    await da.editions.get(next.slug),
    context.get(pagePreviewContext),
  );
}

export function meta({ matches, loaderData }: Route.MetaArgs) {
  const event = loaderData
    ? meetingLd(siteLabels(matches), loaderData.meeting, PAGES.registration.path)
    : null;
  const head = pageHead(matches, {
    path: PAGES.registration.path,
    name: PAGES.registration.name,
    description:
      loaderData?.page?.description ||
      `Registration fees, deadlines, and abstract submission for the next ${siteNameOf(matches)} meeting.`,
    search: loaderData?.page?.searchFields,
  });
  return event ? [...head, jsonLd(event)] : head;
}

export default function Registration({ loaderData }: Route.ComponentProps) {
  return loaderData ? <RegistrationInfo {...loaderData} /> : <NoMeetingYet />;
}
