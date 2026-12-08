import { and, eq, or, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { type Actor, type DB, isAdmin, ValidationError } from "./core";

// A chair does not run the review of an abstract they wrote or submitted: another chair, or an admin, assigns its
// reviewers and decides it. An admin is the last resort, so is not held to this. An author counts by account or by the
// address on the abstract, the same two ways the reviewer conflict check finds one.
export async function ownAbstractIds(
  db: DB,
  actor: Actor,
  abstractIds: string[],
): Promise<Set<string>> {
  if (isAdmin(actor) || abstractIds.length === 0) return new Set();
  const me = await db.query.user.findFirst({
    columns: { email: true },
    where: eq(schema.user.id, actor.userId),
  });
  const email = me?.email.toLowerCase() ?? "";
  const submitted = await db
    .select({ id: schema.abstract.id })
    .from(schema.abstract)
    .where(
      and(inList(schema.abstract.id, abstractIds), eq(schema.abstract.submitterId, actor.userId)),
    );
  const written = await db
    .select({ id: schema.author.abstractId })
    .from(schema.author)
    .where(
      and(
        inList(schema.author.abstractId, abstractIds),
        or(
          eq(schema.author.userId, actor.userId),
          email ? sql`lower(${schema.author.email}) = ${email}` : undefined,
        ),
      ),
    );
  return new Set([...submitted, ...written].map((row) => row.id));
}

/** Refuses when the actor is a chair of an abstract they wrote or submitted; `what` completes "has to ... it". */
export async function refuseOwnAbstract(db: DB, actor: Actor, abstractId: string, what: string) {
  if ((await ownAbstractIds(db, actor, [abstractId])).has(abstractId)) {
    throw new ValidationError(
      `This is your own abstract. Another chair or an admin has to ${what} it.`,
    );
  }
}
