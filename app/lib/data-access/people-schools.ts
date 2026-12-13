import { and, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { type Actor, can, type DB, ForbiddenError, ValidationError } from "./core";

// Another school a person has: one they used to be at, or a second one they hold. Matching reads these beside the
// person's current school (people-match.ts), so a name printed at either finds them.

export function createPersonSchools(db: DB, refuseIfMerged: (id: string) => Promise<void>) {
  return {
    /**
     * Records a school a person is or was at besides the one on their record (any number, with optional years). Matching reads it beside
     * their current school, so a name printed at the other school finds this person.
     */
    async addSchool(
      actor: Actor,
      id: string,
      input: {
        institution: string;
        fromYear?: number | null;
        toYear?: number | null;
      },
    ) {
      if (!can(actor, "people")) throw new ForbiddenError();
      await refuseIfMerged(id);
      const institution = input.institution.trim();
      if (!institution) throw new ValidationError("Enter the school.");
      if (institution.length > 200) throw new ValidationError("That school name is too long.");
      const year = (value: number | null | undefined, label: string) => {
        if (value === null || value === undefined) return null;
        if (!Number.isInteger(value) || value < 1900 || value > 2100) {
          throw new ValidationError(`${label} is a four-digit year.`);
        }
        return value;
      };
      const fromYear = year(input.fromYear, "The first year");
      const toYear = year(input.toYear, "The last year");
      if (fromYear && toYear && fromYear > toYear) {
        throw new ValidationError("The last year is before the first.");
      }
      const [added] = await db
        .insert(schema.personInstitution)
        .values({ personId: id, institution, fromYear, toYear })
        .onConflictDoNothing()
        .returning({ id: schema.personInstitution.id });
      if (!added) throw new ValidationError("That school is already on this person.");
    },

    async removeSchool(actor: Actor, id: string, schoolId: string) {
      if (!can(actor, "people")) throw new ForbiddenError();
      await db
        .delete(schema.personInstitution)
        .where(
          and(eq(schema.personInstitution.id, schoolId), eq(schema.personInstitution.personId, id)),
        );
    },
  };
}
