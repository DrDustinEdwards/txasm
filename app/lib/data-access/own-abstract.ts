import { and, eq, isNull, or, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { type Actor, type DB, isAdmin, isChair, ValidationError } from "./core";
import { normalizeName } from "./people-names";
import { personIdForEmail, provesIdentity } from "./people-find";

// A chair does not run the review of an abstract they wrote, submitted or mentored: another chair, or an admin, assigns its
// reviewers, reads its reviews and decides it. A chair who is an author of it gets the author's view of it and nothing
// more. An admin is the last resort, so is not held to this.

// Who an actor is on an abstract's author lines: the account, the account's address, every address on file for the
// person record behind that address (person_email), and, for an author listed by name alone, the person's recorded names.
export async function identityOf(db: DB, actor: Actor) {
  const me = await db.query.user.findFirst({
    columns: { email: true },
    where: eq(schema.user.id, actor.userId),
  });
  const emails = new Set<string>(me?.email ? [me.email.trim().toLowerCase()] : []);
  const names = new Set<string>();
  const personId = me?.email ? await personIdForEmail(db, me.email) : null;
  if (personId) {
    const mine = await db
      .select({ id: schema.person.id })
      .from(schema.person)
      .where(or(eq(schema.person.id, personId), eq(schema.person.mergedIntoId, personId)));
    const ids = mine.map((p) => p.id);
    const addresses = await db
      .select({ email: schema.personEmail.email })
      .from(schema.personEmail)
      .where(and(inList(schema.personEmail.personId, ids), provesIdentity));
    for (const a of addresses) emails.add(a.email.trim().toLowerCase());
    const spellings = await db
      .select({ normalized: schema.personName.normalized })
      .from(schema.personName)
      .where(inList(schema.personName.personId, ids));
    for (const s of spellings) names.add(s.normalized);
    return { emails, names, personIds: new Set(ids) };
  }
  return { emails, names, personIds: new Set<string>() };
}

export async function ownAbstractIds(
  db: DB,
  actor: Actor,
  abstractIds: string[],
): Promise<Set<string>> {
  if (isAdmin(actor) || abstractIds.length === 0) return new Set();
  const { emails, names, personIds } = await identityOf(db, actor);
  const submitted = await db
    .select({ id: schema.abstract.id })
    .from(schema.abstract)
    .where(
      and(inList(schema.abstract.id, abstractIds), eq(schema.abstract.submitterId, actor.userId)),
    );
  const written = await db
    .select({
      id: schema.author.abstractId,
      userId: schema.author.userId,
      email: schema.author.email,
      personId: schema.author.personId,
      firstName: schema.author.firstName,
      lastName: schema.author.lastName,
    })
    .from(schema.author)
    .where(
      and(
        inList(schema.author.abstractId, abstractIds),
        or(
          eq(schema.author.userId, actor.userId),
          emails.size > 0
            ? sql`lower(${schema.author.email}) IN (SELECT value FROM json_each(${JSON.stringify([...emails])}))`
            : undefined,
          personIds.size > 0 ? inList(schema.author.personId, [...personIds]) : undefined,
          // An author listed by name alone: no account, no address, no matched person.
          names.size > 0
            ? and(
                isNull(schema.author.userId),
                isNull(schema.author.personId),
                or(isNull(schema.author.email), eq(schema.author.email, "")),
              )
            : undefined,
        ),
      ),
    );
  // The faculty mentor named on a student's abstract stands as close to it as an author does.
  const mentored =
    emails.size > 0
      ? await db
          .select({ id: schema.abstract.id })
          .from(schema.abstract)
          .where(
            and(
              inList(schema.abstract.id, abstractIds),
              sql`lower(${schema.abstract.mentorEmail}) IN (SELECT value FROM json_each(${JSON.stringify([...emails])}))`,
            ),
          )
      : [];
  const own = new Set([...submitted, ...mentored].map((row) => row.id));
  for (const row of written) {
    const byName =
      !row.userId &&
      !row.personId &&
      !row.email &&
      names.has(normalizeName(`${row.firstName} ${row.lastName}`));
    const direct =
      row.userId === actor.userId ||
      (row.email && emails.has(row.email.trim().toLowerCase())) ||
      (row.personId && personIds.has(row.personId));
    if (direct || byName) own.add(row.id);
  }
  return own;
}

/** Refuses when the actor is a chair of an abstract they wrote or submitted; `what` completes "has to ... it". */
export async function refuseOwnAbstract(db: DB, actor: Actor, abstractId: string, what: string) {
  if ((await ownAbstractIds(db, actor, [abstractId])).has(abstractId)) {
    throw new ValidationError(
      `This is your own abstract or your student's. Another chair or an admin has to ${what} it.`,
    );
  }
}

/**
 * Whether the actor acts as a chair on this abstract: a chair of its meeting who is neither its author nor its
 * submitter (an admin always does). A chair who is one gets the author's view and the author's rules.
 */
export async function chairsAbstract(
  db: DB,
  actor: Actor,
  abstract: { id: string; editionId: string },
): Promise<boolean> {
  if (!isChair(actor, abstract.editionId)) return false;
  if (isAdmin(actor)) return true;
  return !(await ownAbstractIds(db, actor, [abstract.id])).has(abstract.id);
}
