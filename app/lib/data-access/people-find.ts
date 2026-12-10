import { and, eq, inArray, or } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { PersonEmailSource } from "../../db/schema";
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
 * An address that may prove who someone is: one the system filed itself from a registration or record ("record"), or
 * one somebody confirmed (verified). An address an outside list supplied, or one a signed-in person typed on /account,
 * is only a claim until its link is used or its owner signs in. Anything that reads person_email to find a person by
 * what they signed in or registered with uses this, so a claim never gives anyone a record, an abstract, a
 * certificate or a membership.
 */
export const provesIdentity = or(
  eq(schema.personEmail.source, "record"),
  eq(schema.personEmail.verified, true),
);

/** The same rule as provesIdentity, for a row already read. */
export const provedRow = (row: { source: string; verified: boolean }): boolean =>
  row.source === "record" || row.verified;

/**
 * Whoever holds an address, proved or not. person_email.email is unique, so a row here means no second person can be
 * filed under the address: a caller about to file one must use this, not personIdForEmail, which skips an imported
 * contact nobody has verified.
 */
export async function holderOfEmail(
  db: DB,
  email: string,
): Promise<{ personId: string; proved: boolean; source: PersonEmailSource } | null> {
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
    proved: provedRow(row),
    source: row.source,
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

/**
 * Every address an account may be said to own: the one it signed in with, and the addresses on its person's record that
 * are proved (filed by the system or confirmed). An imported address nobody confirmed is a claim, not a proof, and is
 * left out. Someone else's registration for this person is shown to them by these addresses.
 */
export async function provedAddressesOf(db: DB, accountEmail: string): Promise<string[]> {
  const own = accountEmail.trim().toLowerCase();
  const personId = await personIdForEmail(db, own);
  if (!personId) return [own];
  // The person and everyone merged into them: each merged record's addresses are the person's.
  const people = new Set([personId]);
  for (let hop = 0; hop < MERGE_HOPS; hop += 1) {
    const merged = await db
      .select({ id: schema.person.id })
      .from(schema.person)
      .where(inArray(schema.person.mergedIntoId, [...people]));
    const before = people.size;
    for (const row of merged) people.add(row.id);
    if (people.size === before) break;
  }
  const rows = await db
    .select({
      email: schema.personEmail.email,
      source: schema.personEmail.source,
      verified: schema.personEmail.verified,
    })
    .from(schema.personEmail)
    .where(inArray(schema.personEmail.personId, [...people]));
  return [...new Set([own, ...rows.filter(provedRow).map((row) => row.email)])];
}
