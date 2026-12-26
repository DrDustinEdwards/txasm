import { and, eq, isNull, or, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { type Actor, type DB, isAdmin, isChair, ValidationError } from "./core";
import type { AbstractStatus } from "../vocab";
import { type Identity, isAuthorLine } from "./people-names";
import { provesIdentity } from "./people-find";

// A chair does not run the review of an abstract they wrote, submitted or mentored: another chair, or an admin, assigns its
// reviewers, reads its reviews and decides it. A chair who is an author of it gets the author's view of it and nothing
// more. An admin is the last resort, so is not held to this.

/**
 * Who each sign-in address is on an abstract's lines: the address, and, for the person record behind it and every record
 * merged with it, the proven addresses, the record ids and the recorded names (for an author listed by name alone).
 */
export async function identitiesOf(db: DB, logins: string[]): Promise<Map<string, Identity>> {
  const found = new Map(
    logins.map((login): [string, Identity] => {
      const email = login.trim().toLowerCase();
      return [email, { emails: new Set([email]), names: new Set(), personIds: new Set() }];
    }),
  );
  const rows = await db.all<{ login: string; kind: keyof Identity; value: string }>(sql`
    WITH RECURSIVE family(login, id) AS (
      SELECT ${schema.personEmail.email}, ${schema.personEmail.personId} FROM ${schema.personEmail}
        WHERE ${schema.personEmail.email} IN (SELECT value FROM json_each(${JSON.stringify([...found.keys()])}))
          AND ${provesIdentity}
      UNION SELECT login, person.merged_into_id FROM family JOIN person ON person.id = family.id
        WHERE person.merged_into_id IS NOT NULL
      UNION SELECT login, person.id FROM family JOIN person ON person.merged_into_id = family.id
    )
    SELECT login, 'personIds' AS kind, id AS value FROM family
    UNION ALL SELECT login, 'emails', lower(${schema.personEmail.email}) FROM family
      JOIN ${schema.personEmail} ON ${schema.personEmail.personId} = family.id WHERE ${provesIdentity}
    UNION ALL SELECT login, 'names', person_name.normalized FROM family
      JOIN person_name ON person_name.person_id = family.id`);
  for (const row of rows) found.get(row.login)?.[row.kind].add(row.value);
  return found;
}

export async function identityOf(db: DB, { userId }: { userId: string }): Promise<Identity> {
  const me = await db.query.user.findFirst({
    columns: { email: true },
    where: eq(schema.user.id, userId),
  });
  const [who] = me?.email ? (await identitiesOf(db, [me.email])).values() : [];
  return who ?? { emails: new Set(), names: new Set(), personIds: new Set() };
}

export async function ownAbstractIds(
  db: DB,
  actor: Actor,
  abstractIds: string[],
): Promise<Set<string>> {
  return isAdmin(actor) ? new Set() : abstractsTiedTo(db, actor.userId, abstractIds);
}

/** Those of the abstracts this person submitted, wrote or mentors: they neither chair nor review them. */
export async function abstractsTiedTo(
  db: DB,
  userId: string,
  abstractIds: string[],
): Promise<Set<string>> {
  if (abstractIds.length === 0) return new Set();
  const me = await identityOf(db, { userId });
  const { emails, names, personIds } = me;
  const submitted = await db
    .select({ id: schema.abstract.id })
    .from(schema.abstract)
    .where(and(inList(schema.abstract.id, abstractIds), eq(schema.abstract.submitterId, userId)));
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
          eq(schema.author.userId, userId),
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
    if (isAuthorLine(me, userId, row)) own.add(row.id);
  }
  return own;
}

/** Why someone abstractsTiedTo names is not assigned to review: it completes "Cannot assign: ". */
export const TIED_REVIEWER = "reviewer is an author or the mentor";

/** Refuses when the actor is a chair of an abstract they wrote or submitted; `what` completes "has to ... it". */
export async function refuseOwnAbstract(db: DB, actor: Actor, abstractId: string, what: string) {
  if ((await ownAbstractIds(db, actor, [abstractId])).has(abstractId)) {
    throw new ValidationError(
      `This is your own abstract or your student's. Another chair or an admin has to ${what} it.`,
    );
  }
}

type EnteredDraft = { editionId: string; status: AbstractStatus; enteredById: string | null };

/**
 * Whether the actor finishes this draft for its author: an organizer started it, and the actor chairs its meeting. A
 * draft has no reviews and no decision, so a chair who mentors the student or is an author on it may finish it too.
 */
export const finishesDraft = (actor: Actor, abstract: EnteredDraft): boolean =>
  abstract.status === "draft" &&
  abstract.enteredById !== null &&
  isChair(actor, abstract.editionId);

/**
 * Whether the actor acts as a chair on this abstract: a chair of its meeting who is neither its author nor its
 * submitter (an admin always does). A chair who is one gets the author's view and the author's rules.
 */
export async function chairsAbstract(
  db: DB,
  actor: Actor,
  abstract: { id: string } & EnteredDraft,
): Promise<boolean> {
  if (!isChair(actor, abstract.editionId)) return false;
  if (isAdmin(actor) || finishesDraft(actor, abstract)) return true;
  return !(await ownAbstractIds(db, actor, [abstract.id])).has(abstract.id);
}
