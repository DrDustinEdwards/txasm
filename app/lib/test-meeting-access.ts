// What the test meeting's access and banner share, safe on both sides of the server boundary (docs/test-meeting.md).
import { sha256Hex } from "@dustinedwards/site-runtime/encoding";

/** Where a private link lives: /test-meeting/<slug>/<token>. The one route under it sets the cookie and moves on. */
export const TEST_LINK_PREFIX = "/test-meeting";

export const testLinkPath = (slug: string, token: string) =>
  `${TEST_LINK_PREFIX}/${encodeURIComponent(slug)}/${encodeURIComponent(token)}`;

export const isTestLinkPath = (pathname: string) =>
  pathname === TEST_LINK_PREFIX || pathname.startsWith(`${TEST_LINK_PREFIX}/`);

/** One cookie for each test meeting, so the link of one never opens another. */
export const testCookieName = (editionId: string) => `tm_${editionId}`;

/** One cookie's value from a Cookie header. */
export function cookieValue(header: string | null, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

/**
 * What the cookie holds: a digest of the link's token, never the token. A cookie value that gets out (a log, a shared
 * browser) is not the link, so it cannot be passed on as one, and the server compares it with the digest of the token.
 */
export const testCookieValue = (token: string) => sha256Hex(`test-meeting:${token}`);

export const TEST_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

/** What an email from a test meeting says first, and how its subject begins. */
export const TEST_MAIL_LINE =
  "This message is from a test meeting. Nothing in it is real except a Real Payment Test charge.";
export const TEST_MAIL_PREFIX = "[Test]";

/** The label the Test Payment button and the receipts carry. */
export const TEST_PAYMENT_LABEL = "Test Payment";

/** Headers on every page of a test meeting: kept out of caches, referrers and search. */
export const TEST_PAGE_HEADERS = {
  "Cache-Control": "private, no-store",
  // Outranks Cache-Control at Cloudflare's edge (site-runtime EDGE_CACHE_HEADER), where the public layout asks for a day's
  // storage: a stored copy would be served to anyone, with no link.
  "Cloudflare-CDN-Cache-Control": "no-store",
  // Not "no-referrer": under it a browser sends "Origin: null" with a plain form post, and the pay, change and
  // sign-out forms on a freshly loaded test page were refused as cross-site. "same-origin" still tells other sites nothing.
  "Referrer-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

/** The route parameters that name a meeting, as MeetingRef reads them (data-access/test-meetings.ts). */
export const MEETING_PARAMS = [
  "slug",
  "editionId",
  "abstractId",
  "registrationId",
  "assignmentId",
  "document",
] as const;

export type MeetingParams = Partial<Record<(typeof MEETING_PARAMS)[number], string | undefined>>;

/** The one parameter of a route that names its meeting, in MEETING_PARAMS order; null for a route that names none. */
export function meetingRefOf(
  params: Readonly<Record<string, string | undefined>>,
): MeetingParams | null {
  for (const key of MEETING_PARAMS) {
    const value = params[key];
    if (value) return { [key]: value };
  }
  return null;
}
