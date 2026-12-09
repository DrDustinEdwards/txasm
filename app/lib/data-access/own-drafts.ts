// An author deletes a draft abstract of their own: one statement that matches only a draft they submitted, so a draft
// sent meanwhile, or someone else's, is never deleted. Its authors and affiliations go with it (ON DELETE CASCADE).
import { and, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { type Actor, type DB, NotFoundError } from "./core";

export async function deleteOwnDraft(
  db: DB,
  { abstractId, actorId }: { abstractId: string; actorId: string },
): Promise<{ id: string }> {
  const [gone] = await db
    .delete(schema.abstract)
    .where(
      and(
        eq(schema.abstract.id, abstractId),
        eq(schema.abstract.submitterId, actorId),
        eq(schema.abstract.status, "draft"),
      ),
    )
    .returning({ id: schema.abstract.id });
  // Not a draft, not theirs and not there all read the same, so the answer names no one else's abstract.
  if (!gone) throw new NotFoundError("That draft could not be found.");
  return gone;
}

export function createOwnDrafts(db: DB) {
  return {
    async deleteDraft(actor: Actor, abstractId: string) {
      return deleteOwnDraft(db, { abstractId, actorId: actor.userId });
    },
  };
}
