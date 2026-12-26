import { and, desc, eq, exists, ne, or, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { printedPeople } from "./abstract-people";
import { type Actor, type DB, NotFoundError } from "./core";
import { SYSTEM_IMPORT_USER_ID } from "./importer";
import { identityOf } from "./own-abstract";

/**
 * The abstracts the actor is a co-author of and did not submit. An author line is theirs by their account or by an
 * address they have proved; a name alone, or a record someone matched to it, opens nothing. A draft is its submitter's
 * alone, and the archive's imported abstracts are on the public pages.
 */
async function coAuthored(db: DB, actor: Actor) {
  const { emails } = await identityOf(db, actor);
  const line = schema.author;
  return and(
    ne(schema.abstract.submitterId, actor.userId),
    ne(schema.abstract.submitterId, SYSTEM_IMPORT_USER_ID),
    ne(schema.abstract.status, "draft"),
    exists(
      db
        .select({ id: line.id })
        .from(line)
        .where(
          and(
            eq(line.abstractId, schema.abstract.id),
            or(
              eq(line.userId, actor.userId),
              sql`lower(${line.email}) IN (SELECT value FROM json_each(${JSON.stringify([...emails])}))`,
            ),
          ),
        ),
    ),
  );
}

// What a co-author reads: the abstract, where it stands, and who submitted it. Never the reviews, the organizers' message
// to the submitter, or another author's address.
export function createAbstractsShared(db: DB) {
  return {
    async listCoAuthored(actor: Actor) {
      return db
        .select({
          id: schema.abstract.id,
          title: schema.abstract.title,
          status: schema.abstract.status,
          format: schema.abstract.format,
          submittedAt: schema.abstract.submittedAt,
          editionId: schema.abstract.editionId,
          editionName: schema.edition.name,
          editionSlug: schema.edition.slug,
          submitter: schema.user.name,
        })
        .from(schema.abstract)
        .innerJoin(schema.edition, eq(schema.edition.id, schema.abstract.editionId))
        .innerJoin(schema.user, eq(schema.user.id, schema.abstract.submitterId))
        .where(await coAuthored(db, actor))
        .orderBy(desc(schema.abstract.updatedAt));
    },

    async getCoAuthored(actor: Actor, abstractId: string) {
      const [row] = await db
        .select({
          abstract: {
            title: schema.abstract.title,
            bodyText: schema.abstract.bodyText,
            status: schema.abstract.status,
            level: schema.abstract.level,
            presentationPreference: schema.abstract.presentationPreference,
          },
          edition: {
            name: schema.edition.name,
            status: schema.edition.status,
            submissionDeadline: schema.edition.submissionDeadline,
          },
          category: schema.abstractCategory.name,
          submitter: schema.user.name,
        })
        .from(schema.abstract)
        .innerJoin(schema.edition, eq(schema.edition.id, schema.abstract.editionId))
        .innerJoin(schema.user, eq(schema.user.id, schema.abstract.submitterId))
        .leftJoin(
          schema.abstractCategory,
          eq(schema.abstractCategory.id, schema.abstract.categoryId),
        )
        .where(and(eq(schema.abstract.id, abstractId), await coAuthored(db, actor)));
      // Not found, never forbidden: the answer does not say that an abstract with this id exists.
      if (!row) throw new NotFoundError();
      const { authors, affiliations } = await printedPeople(db, abstractId);
      return {
        ...row,
        authors: authors.map(({ firstName, lastName, isPresenting, affiliationOrdinals }) => ({
          firstName,
          lastName,
          isPresenting,
          affiliationOrdinals,
        })),
        affiliations: affiliations.map(({ institution }) => ({ institution })),
      };
    },
  };
}
