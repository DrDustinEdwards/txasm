import { safeNextPath } from "@dustinedwards/site-runtime/sign-in-form";

// Where a person may be sent back to after signing in: the member pages only, as a path on this site (never a full
// address, so never an open redirect). /account is the page that asks for a fresh sign-in; the rest are the pages a
// signed-out visitor is turned away from.
export const MEMBER_PREFIXES = [
  "/account",
  "/submit",
  "/my",
  "/review",
  "/judging",
  "/abstracts",
  "/chair",
  "/admin",
] as const;

const REGISTER_PATH = /^\/meetings\/[^/?#]+\/register(?:[/?#]|$)/;

/** The path to go back to after signing in, or null when `raw` is not a member page on this site. */
export function memberNext(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  const within = safeNextPath(raw, { fallback: "", within: MEMBER_PREFIXES });
  // /admin/access is where Cloudflare Access sends an admin back from, never a page to return to.
  if (within) return within.startsWith("/admin/access") ? null : within;
  const any = safeNextPath(raw, { fallback: "" });
  return any && REGISTER_PATH.test(any) ? any : null;
}

/** True for the pages that ask for a fresh sign-in (adding a passkey, changing the email, deleting the account). */
export const isReauthPath = (path: string) => /^\/account(?:[/?#]|$)/.test(path);
