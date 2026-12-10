// The society's national meetings held in Texas, listed on the Trail page under the branch's own. The admin keeps them
// at /admin/trail.
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { type Actor, type DB, firstOrNotFound, ForbiddenError, can, ValidationError } from "./core";

export interface NationalMeetingInput {
  year: number;
  city: string;
  name: string;
}

function validate(input: NationalMeetingInput) {
  if (!Number.isInteger(input.year) || input.year < 1899 || input.year > 2100) {
    throw new ValidationError("Year is a four-digit year.");
  }
  const city = input.city.trim();
  const name = input.name.trim();
  if (!city) throw new ValidationError("City is required.");
  if (!name) throw new ValidationError("Meeting name is required.");
  if (city.length > 100 || name.length > 120) {
    throw new ValidationError("Keep the city and the meeting name short.");
  }
  return { year: input.year, city, name };
}

export function createTrailNational(db: DB) {
  return {
    /** Public: newest first. */
    async list() {
      return db
        .select({
          id: schema.trailNationalMeeting.id,
          year: schema.trailNationalMeeting.year,
          city: schema.trailNationalMeeting.city,
          name: schema.trailNationalMeeting.name,
        })
        .from(schema.trailNationalMeeting)
        .orderBy(desc(schema.trailNationalMeeting.year), asc(schema.trailNationalMeeting.name));
    },

    async create(actor: Actor, input: NationalMeetingInput) {
      if (!can(actor, "content")) throw new ForbiddenError();
      const [created] = await db
        .insert(schema.trailNationalMeeting)
        .values(validate(input))
        .returning();
      return created;
    },

    async update(actor: Actor, id: string, input: NationalMeetingInput) {
      if (!can(actor, "content")) throw new ForbiddenError();
      return firstOrNotFound(
        db
          .update(schema.trailNationalMeeting)
          .set(validate(input))
          .where(eq(schema.trailNationalMeeting.id, id))
          .returning(),
      );
    },

    async remove(actor: Actor, id: string) {
      if (!can(actor, "content")) throw new ForbiddenError();
      await db.delete(schema.trailNationalMeeting).where(eq(schema.trailNationalMeeting.id, id));
      return { id };
    },
  };
}
