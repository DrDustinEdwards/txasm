import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import {
  type Actor,
  type DB,
  firstOrNotFound,
  ForbiddenError,
  isAdmin,
  officerAreas,
  ValidationError,
} from "./core";

// Which current officers may open the admin area, and which parts of it. Only an admin reads or changes this: an
// officer cannot widen their own access or hand it on. loadActor (core.ts) reads the same rows on every request.
export function createOfficerAccess(db: DB) {
  return {
    /** Each officer line that has access, by the line's id: the account's email and its areas. */
    async list(actor: Actor) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const rows = await db
        .select({
          officerId: schema.officerAccess.officerId,
          email: schema.user.email,
          areas: schema.officerAccess.areas,
        })
        .from(schema.officerAccess)
        .innerJoin(schema.user, eq(schema.officerAccess.userId, schema.user.id));
      return new Map(
        rows.map((row) => [
          row.officerId,
          { email: row.email, areas: officerAreas(row.areas.split(",")) },
        ]),
      );
    },

    /** Give a current officer's account these areas, replacing what the line had. No area at all is refused: remove. */
    async set(actor: Actor, officerId: string, input: { email: string; areas: string[] }) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const officer = await firstOrNotFound(
        db
          .select({ section: schema.branchOfficer.section })
          .from(schema.branchOfficer)
          .where(eq(schema.branchOfficer.id, officerId)),
      );
      if (officer.section !== "officer") {
        throw new ValidationError("Only a current officer can be given access.");
      }
      const areas = officerAreas(input.areas);
      if (areas.length === 0) throw new ValidationError("Tick at least one area.");
      const email = input.email.trim().toLowerCase();
      if (!email) throw new ValidationError("Enter the email the officer signs in with.");
      const [account] = await db
        .select({ id: schema.user.id })
        .from(schema.user)
        .where(eq(schema.user.email, email));
      if (!account) {
        throw new ValidationError(
          "No account uses that email yet. Ask the officer to sign in to the site once, then add them.",
        );
      }
      const values = { userId: account.id, areas: areas.join(","), updatedAt: new Date() };
      await db
        .insert(schema.officerAccess)
        .values({ officerId, ...values })
        .onConflictDoUpdate({ target: schema.officerAccess.officerId, set: values });
      return { officerId, areas };
    },

    async remove(actor: Actor, officerId: string) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      await db.delete(schema.officerAccess).where(eq(schema.officerAccess.officerId, officerId));
      return { officerId };
    },
  };
}
