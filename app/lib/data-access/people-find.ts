import { and, eq, ne, or, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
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

/** A person's id and the id of every record merged into them, however deep: what is on any of those is the person's. */
export async function mergedGroup(db: DB, id: string): Promise<string[]> {
  const rows = await db.all<{ id: string }>(sql`
    WITH RECURSIVE family(id) AS (
      SELECT ${id} UNION SELECT person.id FROM person JOIN family ON person.merged_into_id = family.id
    )
    SELECT id FROM family`);
  return rows.map((row) => row.id);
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
 * Not an address somebody only typed on /account. Anyone can type any address there, so until its link is used it is on
 * file for nobody: a list that names the address goes by the name beside it.
 */
export const onFile = or(ne(schema.personEmail.source, "account"), provesIdentity);

/** Files an address an outside list gives for a person as a contact, in place of a claim somebody typed; any other row stays. */
export const fileContact = (
  db: DB,
  row: { personId: string; email: string; lastUsedAt?: Date | null },
) =>
  db
    .insert(schema.personEmail)
    .values({ ...row, source: "imported", verified: false })
    .onConflictDoUpdate({
      target: schema.personEmail.email,
      set: { personId: row.personId, source: "imported", lastUsedAt: row.lastUsedAt ?? null },
      setWhere: and(
        eq(schema.personEmail.source, "account"),
        eq(schema.personEmail.verified, false),
      ),
    });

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

/** The person record each address is on file for (onFile, merges followed), keyed by the address. */
export async function personsByAddress(db: DB, emails: string[]) {
  const person = {
    id: schema.person.id,
    name: schema.person.displayName,
    institution: schema.person.institution,
    mergedIntoId: schema.person.mergedIntoId,
  };
  const addresses = emails.map((email) => email.trim().toLowerCase());
  const rows = await db
    .select({ email: schema.personEmail.email, ...person })
    .from(schema.personEmail)
    .innerJoin(schema.person, eq(schema.person.id, schema.personEmail.personId))
    .where(and(inList(schema.personEmail.email, addresses), onFile));
  const found = new Map<string, { id: string; name: string; institution: string | null }>();
  for (const { email, ...row } of rows) {
    const [top] = row.mergedIntoId
      ? await db
          .select(person)
          .from(schema.person)
          .where(eq(schema.person.id, await topPersonId(db, row.id)))
      : [row];
    if (top) found.set(email, top);
  }
  return found;
}

/**
 * Each account row's name: the account's own, or else (an account made by a sign-in link has none) the name on the
 * person record its address is on file for.
 */
export async function withNames<T extends { name: string | null; email: string }>(
  db: DB,
  rows: T[],
): Promise<T[]> {
  const nameless = rows.filter((row) => !row.name?.trim()).map((row) => row.email);
  if (nameless.length === 0) return rows;
  const people = await personsByAddress(db, nameless);
  return rows.map((row) =>
    row.name?.trim()
      ? row
      : { ...row, name: people.get(row.email.trim().toLowerCase())?.name ?? null },
  );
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
  const rows = await db
    .select({
      email: schema.personEmail.email,
      source: schema.personEmail.source,
      verified: schema.personEmail.verified,
    })
    .from(schema.personEmail)
    .where(inList(schema.personEmail.personId, await mergedGroup(db, personId)));
  return [...new Set([own, ...rows.filter(provedRow).map((row) => row.email)])];
}
