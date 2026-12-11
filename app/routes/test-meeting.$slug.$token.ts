import { redirect } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import type { Route } from "./+types/test-meeting.$slug.$token";
import { getDataAccess } from "~/lib/data-access";
import {
  TEST_COOKIE_MAX_AGE,
  TEST_PAGE_HEADERS,
  testCookieName,
  testCookieValue,
} from "~/lib/test-meeting-access";

// A test meeting's private link (docs/test-meeting.md). The token is in this address once: a right one sets the cookie
// that opens that one meeting and moves on to its page with the token gone from the address; a wrong one is a plain 404.
export async function loader({ context, params }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const meeting = await da.testMeetings.openLink(params.slug, params.token);
  if (!meeting) throw new Response("Not found", { status: 404, headers: TEST_PAGE_HEADERS });
  const headers = new Headers(TEST_PAGE_HEADERS);
  headers.append(
    "Set-Cookie",
    `${testCookieName(meeting.id)}=${await testCookieValue(params.token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${TEST_COOKIE_MAX_AGE}`,
  );
  return redirect(`/meetings/${meeting.slug}`, { headers });
}
