// The account page's two actions that go through Better Auth: the name, and deleting the account.
import { SIGN_IN_PATH } from "@dustinedwards/site-runtime/sign-in-path";
import { redirect } from "react-router";
import type { getAuth } from "./auth.server";

// The name on the account, kept by Better Auth, and on the person's record (`record`). A name already printed on an abstract or registration stays as it was.
export async function saveName(
  auth: Awaited<ReturnType<typeof getAuth>>,
  request: Request,
  raw: string,
  record: (name: string) => Promise<void>,
) {
  const name = raw.trim().replace(/\s+/g, " ");
  const refuse = (text: string) => ({ fieldErrors: [{ id: "account-name", text }] });
  if (!name) return refuse("Enter a name.");
  if (name.length > 80) return refuse("Keep the name under 80 characters.");
  await auth.api.updateUser({ headers: request.headers, body: { name } });
  await record(name);
  return { nameSaved: "Name saved." };
}

// Through Better Auth's handler, for its limiter and origin check, as the sign-in form does. Better
// Auth refuses a sign-in older than FRESH_SECONDS (SESSION_EXPIRED), and app/lib/auth.server.ts an
// account that holds a Meeting role (ACCOUNT_HAS_ROLE). Meeting records stay. Deleted, the browser's cookies are
// cleared and the person lands on the sign-in page.
export async function deleteThroughAuth(
  auth: Awaited<ReturnType<typeof getAuth>>,
  request: Request,
) {
  const headers = new Headers({ "Content-Type": "application/json" });
  for (const name of ["cookie", "origin", "cf-connecting-ip", "user-agent"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const response = await auth.handler(
    new Request(new URL("/api/auth/delete-user", request.url), {
      method: "POST",
      headers,
      body: "{}",
    }),
  );
  if (response.ok) {
    const cleared = new Headers();
    for (const cookie of response.headers.getSetCookie()) cleared.append("Set-Cookie", cookie);
    throw redirect(`${SIGN_IN_PATH}?deleted=1`, { headers: cleared });
  }
  const { code } = (await response.json().catch(() => ({}))) as { code?: string };
  if (code === "SESSION_EXPIRED")
    return {
      deleteError: "Your sign-in is too old to delete the account. Sign in again, then try.",
    };
  if (code === "ACCOUNT_HAS_ROLE")
    return { deleteError: "Your account holds a role in a meeting, so it was not deleted." };
  return { deleteError: "The account was not deleted. Try again." };
}
