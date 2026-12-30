import { and, asc, eq } from "drizzle-orm";
import { inList, runBatch } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { type Actor, can, type DB, ForbiddenError, ValidationError } from "./core";

// Another school a person has: one they used to be at, or a second one they hold. Matching reads these beside the
// person's current school (people-match.ts), so a name printed at either finds them.

/** Each person's other schools by name, there-now ones first (no last year), for a list that shows a school beside a name. */
async function otherSchoolsOf(db: DB, personIds: readonly string[]) {
  const byPerson = new Map<string, string[]>();
  if (personIds.length === 0) return byPerson;
  const rows = await db
    .select()
    .from(schema.personInstitution)
    .where(inList(schema.personInstitution.personId, personIds))
    .orderBy(asc(schema.personInstitution.institution));
  const nowFirst = [...rows].sort((a, b) => Number(a.toYear !== null) - Number(b.toYear !== null));
  for (const r of nowFirst) {
    byPerson.set(r.personId, [...(byPerson.get(r.personId) ?? []), r.institution]);
  }
  return byPerson;
}

/** The rows with each person's other schools added, for a list. */
export async function withOtherSchools<T extends { id: string }>(db: DB, rows: T[]) {
  const others = await otherSchoolsOf(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((r) => ({ ...r, otherSchools: others.get(r.id) ?? [] }));
}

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
        /** This is where they are now: it becomes the school on their record, and the one that was there is kept as another. */
        current?: boolean;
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
      if (input.current && toYear) {
        throw new ValidationError("A school they are at now has no last year.");
      }
      if (input.current) {
        // The record's own school is the one the people list shows: make it this one, taking it off the other-schools
        // list if it was there, and keep the one that was there beside it (it ended when this one began).
        const [person] = await db
          .select({ institution: schema.person.institution })
          .from(schema.person)
          .where(eq(schema.person.id, id));
        const was = person?.institution?.trim();
        if (was === institution)
          throw new ValidationError("That is already the school on their record.");
        // One write, so a failure leaves neither school lost. A row the old school already had takes the year it ended.
        await runBatch(db, [
          db
            .delete(schema.personInstitution)
            .where(
              and(
                eq(schema.personInstitution.personId, id),
                eq(schema.personInstitution.institution, institution),
              ),
            ),
          db.update(schema.person).set({ institution }).where(eq(schema.person.id, id)),
          ...(was
            ? [
                db
                  .insert(schema.personInstitution)
                  .values({ personId: id, institution: was, toYear: fromYear })
                  .onConflictDoUpdate({
                    target: [
                      schema.personInstitution.personId,
                      schema.personInstitution.institution,
                    ],
                    set: { toYear: fromYear },
                  }),
              ]
            : []),
        ]);
        return;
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
