// A meeting's options that are not dates or places: whether its reviewers see who wrote an abstract, and the note shown
// on its public abstracts list. The admin sets them on the meeting's page.
import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import {
  type Actor,
  type DB,
  firstOrNotFound,
  ForbiddenError,
  isAdmin,
  ValidationError,
} from "./core";

/** The longest abstracts-list note the meeting page takes. */
export const LIST_NOTE_MAX = 500;

export function createEditionOptions(db: DB) {
  return {
    async save(
      actor: Actor,
      editionId: string,
      input: { hideAuthorsFromReviewers: boolean; listNote: string },
    ) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const listNote = input.listNote.trim();
      if (listNote.length > LIST_NOTE_MAX) {
        throw new ValidationError(
          `Keep the abstracts list note to ${LIST_NOTE_MAX} characters or fewer.`,
        );
      }
      return firstOrNotFound(
        db
          .update(schema.edition)
          .set({
            hideAuthorsFromReviewers: input.hideAuthorsFromReviewers,
            listNote: listNote || null,
          })
          .where(eq(schema.edition.id, editionId))
          .returning({ id: schema.edition.id }),
      );
    },
  };
}
