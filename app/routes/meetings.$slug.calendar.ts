// A meeting and its dates still ahead as an .ics file: the Add to Calendar link on its Registration Information. Served
// for the meetings whose page is public (one to come, or one with its program out) and for a test meeting the guard let
// this visitor into; 404 otherwise, and for a meeting with no start date. A past meeting's file is its event alone.
import type { Route } from "./+types/meetings.$slug.calendar";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { calendarFile, meetingEvents } from "~/lib/calendar";
import { registrationInfo } from "~/lib/registration-info.server";
import { SITE_ORIGIN } from "~/lib/site-meta";
import { testMeetingContext } from "~/lib/test-meeting-guard.server";

export async function loader({ context, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const isTest = context.get(testMeetingContext)?.slug === params.slug;
  if (!isTest) {
    const [upcoming, held] = await Promise.all([
      da.editions.listUpcoming(),
      da.editions.listPublic({ slug: params.slug }),
    ]);
    if (held.length === 0 && !upcoming.some((m) => m.slug === params.slug)) {
      throw new Response("Not found", { status: 404 });
    }
  }
  const edition = await da.editions.get(params.slug);
  const { meeting } = await registrationInfo(da, env, edition, null);
  const file = calendarFile(meetingEvents({ editionId: edition.id, meeting, origin: SITE_ORIGIN }));
  if (!file) throw new Response("Not found", { status: 404 });
  return new Response(file, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${edition.slug.replace(/[^A-Za-z0-9-]/g, "")}.ics"`,
      "Cache-Control": "public, max-age=300",
    },
  });
}
