import { and, eq, ne, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import {
  type Actor,
  AlreadyExistsError,
  type DB,
  ForbiddenError,
  can,
  NotFoundError,
  ValidationError,
} from "./core";

// Abstract categories, per edition. Admin manages them; authors read them to
// pick one on the submission form. Hard delete is fine (no active flag).
export function createAbstractCategories(db: DB) {
  return {
    async listForEdition(actor: Actor, editionId: string) {
      if (!can(actor, "meetings", editionId)) throw new ForbiddenError();
      return db
        .select()
        .from(schema.abstractCategory)
        .where(eq(schema.abstractCategory.editionId, editionId))
        .orderBy(schema.abstractCategory.sortOrder, schema.abstractCategory.name);
    },

    // Author-facing read for the submission form. Any signed-in user picks one,
    // so this is not admin-gated; it exposes only category names.
    async listForSubmission(editionId: string) {
      return db
        .select()
        .from(schema.abstractCategory)
        .where(eq(schema.abstractCategory.editionId, editionId))
        .orderBy(schema.abstractCategory.sortOrder, schema.abstractCategory.name);
    },

    async create(actor: Actor, input: { editionId: string; name: string; sortOrder?: number }) {
      if (!can(actor, "meetings", input.editionId)) throw new ForbiddenError();
      const name = input.name.trim();
      if (!name) throw new ValidationError("Name is required.");

      const existing = await db.query.abstractCategory.findFirst({
        where: and(
          eq(schema.abstractCategory.editionId, input.editionId),
          // Names that differ only by case are the same topic.
          sql`lower(${schema.abstractCategory.name}) = ${name.toLowerCase()}`,
        ),
      });
      const taken = () =>
        new AlreadyExistsError(`A category named "${name}" already exists for this meeting.`);
      if (existing) throw taken();

      const edition = await db.query.edition.findFirst({
        columns: { id: true },
        where: eq(schema.edition.id, input.editionId),
      });
      if (!edition) throw new NotFoundError("meeting not found");

      const [created] = await db
        .insert(schema.abstractCategory)
        .values({
          editionId: input.editionId,
          name,
          sortOrder: input.sortOrder ?? 0,
        })
        // The database settles two adds at once: the second writes nothing.
        .onConflictDoNothing()
        .returning();
      if (!created) throw taken();
      return created;
    },

    async update(actor: Actor, id: string, patch: { name?: string; sortOrder?: number }) {
      const row = await db.query.abstractCategory.findFirst({
        where: eq(schema.abstractCategory.id, id),
      });
      if (!can(actor, "meetings", row?.editionId)) throw new ForbiddenError();
      if (!row) throw new NotFoundError();

      const set: Partial<typeof schema.abstractCategory.$inferInsert> = {};
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (!name) throw new ValidationError("Name is required.");
        if (name !== row.name) {
          const dupe = await db.query.abstractCategory.findFirst({
            where: and(
              eq(schema.abstractCategory.editionId, row.editionId),
              sql`lower(${schema.abstractCategory.name}) = ${name.toLowerCase()}`,
              ne(schema.abstractCategory.id, id),
            ),
          });
          if (dupe) {
            throw new AlreadyExistsError(
              `A category named "${name}" already exists for this meeting.`,
            );
          }
        }
        set.name = name;
      }
      if (patch.sortOrder !== undefined) set.sortOrder = patch.sortOrder;

      if (Object.keys(set).length > 0) {
        await db.update(schema.abstractCategory).set(set).where(eq(schema.abstractCategory.id, id));
      }
      return db.query.abstractCategory.findFirst({
        where: eq(schema.abstractCategory.id, id),
      });
    },

    async remove(actor: Actor, id: string) {
      const row = await db.query.abstractCategory.findFirst({
        where: eq(schema.abstractCategory.id, id),
      });
      if (!can(actor, "meetings", row?.editionId)) throw new ForbiddenError();
      if (!row) throw new NotFoundError();
      // abstract.category_id has no ON DELETE, so a topic in use is refused rather than failing the foreign key.
      const used = await db.query.abstract.findFirst({
        columns: { id: true },
        where: eq(schema.abstract.categoryId, id),
      });
      if (used)
        throw new ValidationError("This topic is in use by abstracts, so it cannot be removed.");
      await db.delete(schema.abstractCategory).where(eq(schema.abstractCategory.id, id));
      return { id };
    },
  };
}
