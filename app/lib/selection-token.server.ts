import { safeEqual } from "@dustinedwards/site-runtime/compare";
import { hmacSha256Hex } from "@dustinedwards/site-runtime/encoding";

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

const sign = (secret: string, selection: Selection): Promise<string> =>
  hmacSha256Hex(
    secret,
    JSON.stringify([
      "selection",
      selection.userId,
      selection.editionId,
      selection.what,
      [...new Set(selection.ids)].sort(),
    ]),
  );

export const selectionToken = sign;

/** Whether `token` is the one made for exactly this selection. */
export async function selectionMatches(
  secret: string,
  selection: Selection,
  token: string,
): Promise<boolean> {
  return token !== "" && safeEqual(await sign(secret, selection), token);
}
