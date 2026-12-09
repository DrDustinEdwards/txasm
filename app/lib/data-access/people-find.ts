import { and, eq, ne, or } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { DB } from "./core";

/** How many merges a chain may run through before it is taken for a loop. */
export const MERGE_HOPS = 20;

/** The person a merged person now is, read from a map of merged-away id to the id it went into. */
export function topIn(parent: ReadonlyMap<string, string | null | undefined>, id: string): string {
  let current = id;
  for (let hops = 0; hops < MERGE_HOPS && parent.get(current); hops += 1)
    current = parent.get(current)!;
  return current;
}

/** The person a merged person now is: itself when it was never merged. */
export async function topPersonId(db: DB, id: string): Promise<string> {
  let current = id;
  for (let hops = 0; hops < MERGE_HOPS; hops += 1) {
    const [row] = await db
      .select({ mergedIntoId: schema.person.mergedIntoId })
      .from(schema.person)
      .where(eq(schema.person.id, current));
    if (!row?.mergedIntoId) break;
    current = row.mergedIntoId;
  }
  return current;
}

/**
 * An address that may prove who someone is: every address but one imported from an outside list that nobody has
 * verified. Anything that reads person_email to find a person by what they signed in or registered with uses this, so an
 * imported address, which is only a contact, never gives anyone a record, an abstract or a membership.
 */
export const provesIdentity = or(
  ne(schema.personEmail.source, "imported"),
  eq(schema.personEmail.verified, true),
);

/**
 * Whoever holds an address, proved or not. person_email.email is unique, so a row here means no second person can be
 * filed under the address: a caller about to file one must use this, not personIdForEmail, which skips an imported
 * contact nobody has verified.
 */
export async function holderOfEmail(
  db: DB,
  email: string,
): Promise<{ personId: string; proved: boolean } | null> {
  const address = email.trim().toLowerCase();
  if (!address) return null;
  const [row] = await db
    .select({
      personId: schema.personEmail.personId,
      source: schema.personEmail.source,
      verified: schema.personEmail.verified,
    })
    .from(schema.personEmail)
    .where(eq(schema.personEmail.email, address));
  if (!row) return null;
  return {
    personId: await topPersonId(db, row.personId),
    proved: row.source !== "imported" || row.verified,
  };
}

/** The person an address is on file for, or null. Nothing is guessed from a name. */
export async function personIdForEmail(db: DB, email: string): Promise<string | null> {
  const address = email.trim().toLowerCase();
  if (!address) return null;
  const [match] = await db
    .select({ personId: schema.personEmail.personId })
    .from(schema.personEmail)
    .where(and(eq(schema.personEmail.email, address), provesIdentity));
  return match ? topPersonId(db, match.personId) : null;
}
