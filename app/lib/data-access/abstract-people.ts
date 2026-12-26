import { eq } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import { isEmail } from "@dustinedwards/site-runtime/email";
import * as schema from "../../db/schema";
import type { FieldError } from "../field-errors";
import type { DB } from "./core";

// What the people on an abstract must look like for it to be submitted. The program and the book print the presenting
// author, the reviewers' conflict check and the People page read the author emails, and the contact is the corresponding
// author, so a submitted abstract needs each of them to be real.

const MAX_AUTHORS = 30;

export interface AbstractPeople {
  authors: {
    firstName: string;
    lastName: string;
    email: string | null;
    isPresenting: boolean;
    isCorresponding: boolean;
    /** Whether an institution on the abstract is ticked for them. */
    affiliated: boolean;
  }[];
  affiliationCount: number;
}

/** The people saved on an abstract. */
export async function loadPeople(db: DB, abstractId: string): Promise<AbstractPeople> {
  const [authors, affiliations, links] = await Promise.all([
    db.select().from(schema.author).where(eq(schema.author.abstractId, abstractId)),
    db
      .select({ id: schema.affiliation.id })
      .from(schema.affiliation)
      .where(eq(schema.affiliation.abstractId, abstractId)),
    db
      .select({ authorId: schema.authorAffiliation.authorId })
      .from(schema.authorAffiliation)
      .innerJoin(schema.author, eq(schema.author.id, schema.authorAffiliation.authorId))
      .where(eq(schema.author.abstractId, abstractId)),
  ]);
  const affiliated = new Set(links.map((l) => l.authorId));
  return {
    authors: authors.map((a) => ({ ...a, affiliated: affiliated.has(a.id) })),
    affiliationCount: affiliations.length,
  };
}

/** The authors and affiliations saved on an abstract, in printed order, each author with the numbers of theirs. */
export async function printedPeople(db: DB, abstractId: string) {
  const authors = await db
    .select()
    .from(schema.author)
    .where(eq(schema.author.abstractId, abstractId))
    .orderBy(schema.author.ordinal);
  const affiliations = await db
    .select()
    .from(schema.affiliation)
    .where(eq(schema.affiliation.abstractId, abstractId))
    .orderBy(schema.affiliation.ordinal);

  const ordinalById = new Map(affiliations.map((a) => [a.id, a.ordinal]));
  const ordinalsByAuthor = new Map<string, number[]>();
  if (authors.length > 0) {
    const links = await db
      .select()
      .from(schema.authorAffiliation)
      .where(
        inList(
          schema.authorAffiliation.authorId,
          authors.map((a) => a.id),
        ),
      );
    for (const link of links) {
      const ord = ordinalById.get(link.affiliationId);
      if (ord === undefined) continue;
      const list = ordinalsByAuthor.get(link.authorId) ?? [];
      list.push(ord);
      ordinalsByAuthor.set(link.authorId, list);
    }
  }
  return {
    authors: authors.map((a) => ({
      ...a,
      affiliationOrdinals: (ordinalsByAuthor.get(a.id) ?? []).sort((x, y) => x - y),
    })),
    affiliations,
  };
}

/** Everything wrong with the people of an abstract about to be submitted, each with the id of its part of the form. */
export function peopleErrors({ authors, affiliationCount }: AbstractPeople): FieldError[] {
  const errors: FieldError[] = [];
  const authorsId = "authors";
  if (authors.length === 0) {
    errors.push({ id: authorsId, text: "Add at least one author before submitting." });
  }
  if (authors.length > MAX_AUTHORS) {
    errors.push({ id: authorsId, text: `An abstract can have up to ${MAX_AUTHORS} authors.` });
  }
  if (!authors.some((a) => a.isPresenting)) {
    errors.push({ id: authorsId, text: "Mark who is presenting before submitting." });
  }
  const contact = authors.filter((a) => a.isCorresponding);
  if (contact.length === 0) {
    errors.push({ id: authorsId, text: "Mark a corresponding author before submitting." });
  } else if (!contact.some((a) => a.email && isEmail(a.email))) {
    errors.push({ id: authorsId, text: "The corresponding author needs an email address." });
  }
  if (affiliationCount === 0) {
    errors.push({ id: "affiliations", text: "Add at least one institution before submitting." });
  }
  const missing = authors.find((a) => !a.affiliated);
  if (missing && affiliationCount > 0) {
    const who = `${missing.firstName} ${missing.lastName}`.trim() || "An author";
    errors.push({ id: authorsId, text: `${who} needs an institution. Tick one under their name.` });
  }
  return errors;
}
