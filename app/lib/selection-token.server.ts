import { safeEqual } from "@dustinedwards/site-runtime/compare";

/**
 * What a confirm step signs so the post that confirms acts on exactly what was shown: the person, the meeting, what is
 * to be done and the rows, in a fixed order. A confirmation made for one set of rows is refused for any other, by a
 * stale page, a changed box or a hand-made post.
 */
export interface Selection {
  userId: string;
  editionId: string;
  /** What will be done to the rows, such as "accept-many:poster". */
  what: string;
  ids: readonly string[];
}

async function sign(secret: string, selection: Selection): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const message = JSON.stringify([
    "selection",
    selection.userId,
    selection.editionId,
    selection.what,
    [...new Set(selection.ids)].sort(),
  ]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const selectionToken = sign;

/** Whether `token` is the one made for exactly this selection. */
export async function selectionMatches(
  secret: string,
  selection: Selection,
  token: string,
): Promise<boolean> {
  return token !== "" && safeEqual(await sign(secret, selection), token);
}
