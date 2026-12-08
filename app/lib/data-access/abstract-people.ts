import { eq } from "drizzle-orm";
import { htmlToText } from "@drdustinedwards/site-helpers/text";
import * as schema from "../../db/schema";
import { type DB, ValidationError } from "./core";

// What the people on an abstract must look like for it to be submitted. The program and the book print the presenting
// author, the reviewers' conflict check and the People page read the author emails, and the contact is the corresponding
// author, so a submitted abstract needs each of them to be real.

export const MAX_TITLE_CHARACTERS = 300;
export const MAX_AUTHORS = 30;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function assertPeopleSubmittable(
  db: DB,
  abstractId: string,
  title: string,
): Promise<void> {
  if (htmlToText(title).length > MAX_TITLE_CHARACTERS) {
    throw new ValidationError(
      `The title is too long. Keep it under ${MAX_TITLE_CHARACTERS} characters.`,
    );
  }
  const [authors, affiliations, links] = await Promise.all([
    db.select().from(schema.author).where(eq(schema.author.abstractId, abstractId)),
    db.select().from(schema.affiliation).where(eq(schema.affiliation.abstractId, abstractId)),
    db
      .select({
        authorId: schema.authorAffiliation.authorId,
        affiliationId: schema.authorAffiliation.affiliationId,
      })
      .from(schema.authorAffiliation)
      .innerJoin(schema.author, eq(schema.author.id, schema.authorAffiliation.authorId))
      .where(eq(schema.author.abstractId, abstractId)),
  ]);
  if (authors.length > MAX_AUTHORS) {
    throw new ValidationError(`An abstract can have up to ${MAX_AUTHORS} authors.`);
  }
  if (!authors.some((a) => a.isPresenting)) {
    throw new ValidationError("Mark who is presenting before submitting.");
  }
  const contact = authors.filter((a) => a.isCorresponding);
  if (contact.length === 0) {
    throw new ValidationError("Mark a corresponding author before submitting.");
  }
  if (!contact.some((a) => a.email && EMAIL_PATTERN.test(a.email))) {
    throw new ValidationError("The corresponding author needs an email address.");
  }
  if (affiliations.length === 0) {
    throw new ValidationError("Add at least one institution before submitting.");
  }
  const withInstitution = new Set(links.map((l) => l.authorId));
  const missing = authors.find((a) => !withInstitution.has(a.id));
  if (missing) {
    const who = `${missing.firstName} ${missing.lastName}`.trim() || "An author";
    throw new ValidationError(`${who} needs an institution. Tick one under their name.`);
  }
}
