// The one guard in front of every page under a meeting (docs/test-meeting.md). A test meeting answers 404 to everyone
// but a visitor holding its private link's cookie and a person who runs it. It is root.tsx's middleware, so every route
// passes it: a loader, an action, a resource route and a data request alike; tests/test-meeting-routes.test.ts proves
// that each route that names a meeting is one the guard can resolve.
import { createContext, type MiddlewareFunction } from "react-router";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getActor, getDataAccess, isAdmin } from "./data-access";
import { getSessionUser, requireAdminAccess, withAccess } from "./auth.server";
import {
  isTestLinkPath,
  meetingRefOf,
  TEST_PAGE_HEADERS,
  testCookieName,
} from "./test-meeting-access";

/** The test meeting the request is for, set by the guard; null on every other request. */
export const testMeetingContext = createContext<{ id: string; slug: string; name: string } | null>(
  null,
);

/** One cookie's value from a Cookie header. */
export function cookieValue(header: string | null, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

const isAdminPath = (request: Request) => new URL(request.url).pathname.startsWith("/admin/");

/** The answer a test meeting gives a visitor without its link: the one a meeting that does not exist gives. */
const hidden = () => new Response("Not found", { status: 404, headers: TEST_PAGE_HEADERS });

export const testMeetingGuard: MiddlewareFunction<Response> = async (
  { request, params, context },
  next,
) => {
  if (isTestLinkPath(new URL(request.url).pathname)) return next();
  const ref = meetingRefOf(params);
  if (!ref) return next();
  const { env } = context.get(cloudflareContext);
  const da = getDataAccess(env);
  const meeting = await da.testMeetings.find(ref);
  if (!meeting?.isTest) return next();
  let open = await da.testMeetings.admits(
    meeting.id,
    cookieValue(request.headers.get("cookie"), testCookieName(meeting.id)),
  );
  if (!open) {
    const user = await getSessionUser(request);
    if (user) {
      const actor = await getActor(env, user);
      // An admin page's own guard sends an admin through Access; this one stands before it, so it does the same.
      if (isAdmin(actor) && isAdminPath(request)) await requireAdminAccess(request);
      open = da.testMeetings.mayRun(await withAccess(request, actor), meeting.id);
    }
  }
  if (!open) throw hidden();
  context.set(testMeetingContext, { id: meeting.id, slug: meeting.slug, name: meeting.name });
  const response = await next();
  for (const [name, value] of Object.entries(TEST_PAGE_HEADERS)) response.headers.set(name, value);
  return response;
};
