import { safeEqual } from "@dustinedwards/site-runtime/compare";
import { hmacSha256Hex } from "@dustinedwards/site-runtime/encoding";
import { cookieValue } from "./test-meeting-access";
import { VIEW_AS_ROLES, type ViewAs, type ViewAsRole } from "./view-as";

// Where View As is kept: one HttpOnly cookie, "role.meeting.signature". The signature is an HMAC over the sign-in
// session's id too, so the cookie says nothing under any other session, and ends with sign-out. Who may use it is
// decided where it is read (getSessionUser and getActor), never by the cookie.
const COOKIE = "txasm_view_as";
const ATTRIBUTES = "Path=/; HttpOnly; Secure; SameSite=Lax";

const macOf = (env: Env, sessionId: string, { role, editionId }: ViewAs) =>
  hmacSha256Hex(env.BETTER_AUTH_SECRET, JSON.stringify(["view-as", sessionId, role, editionId]));

export async function viewAsCookie(env: Env, sessionId: string, viewAs: ViewAs): Promise<string> {
  const value = `${viewAs.role}.${viewAs.editionId}.${await macOf(env, sessionId, viewAs)}`;
  return `${COOKIE}=${value}; ${ATTRIBUTES}`;
}

export const clearViewAsCookie = `${COOKIE}=; ${ATTRIBUTES}; Max-Age=0`;

export const hasViewAsCookie = (request: Request) =>
  Boolean(cookieValue(request.headers.get("cookie"), COOKIE));

/** What the request's cookie asks for, when this server signed it for this sign-in session; else null. */
export async function readViewAs(
  env: Env,
  request: Request,
  sessionId: string,
): Promise<ViewAs | null> {
  const value = cookieValue(request.headers.get("cookie"), COOKIE);
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [role, editionId, mac] = parts as [string, string, string];
  if (!(VIEW_AS_ROLES as readonly string[]).includes(role)) return null;
  const viewAs = { role: role as ViewAsRole, editionId };
  return (await safeEqual(mac, await macOf(env, sessionId, viewAs))) ? viewAs : null;
}
