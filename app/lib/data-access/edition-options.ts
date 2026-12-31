// A meeting's options that are not dates or places: whether its reviewers see who wrote an abstract, and the note shown
// on its public abstracts list. The admin sets them on the meeting's page.
import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { type Actor, type DB, firstOrNotFound, ForbiddenError, can, ValidationError } from "./core";

/** The longest abstracts-list note the meeting page takes. */
export const LIST_NOTE_MAX = 500;

/** The note as it is stored, refused when too long: the settings page asks before it saves anything. */
export function checkedListNote(note: string): string {
  const listNote = note.trim();
  if (listNote.length > LIST_NOTE_MAX) {
    throw new ValidationError(
      `Keep the abstracts list note to ${LIST_NOTE_MAX} characters or fewer.`,
    );
  }
  return listNote;
}

export function createEditionOptions(db: DB) {
  return {
    async save(
      actor: Actor,
      editionId: string,
      input: { hideAuthorsFromReviewers: boolean; listNote: string },
    ) {
      if (!can(actor, "meetings", editionId)) throw new ForbiddenError();
      const listNote = checkedListNote(input.listNote);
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
