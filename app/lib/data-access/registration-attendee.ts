import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { chunked, inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import type { Actor, DB } from "./core";
import { provedAddressesOf } from "./people-find";

// The person a registration is for, when another account made it (a professor registering a student). The attendee
// sees it and answers for themselves; paying, changing and canceling stay with the account that made it. An address
// is the attendee's only when it is proved: the one they sign in with, or one confirmed on their record. A typed or
// imported address nobody confirmed is a claim and shows them nothing.

type Registration = typeof schema.registration.$inferSelect;

/**
 * Whether a registration's address is one of these (at most 80, D1 binds 100 values a statement). The comparison ignores
 * case, in SQL as well as in code, so a row an organizer or an import stored as "Pat@Example.org" still belongs to its owner.
 */
const emailIn = (addresses: string[]) =>
  inArray(
    sql<string>`lower(${schema.registration.email})`,
    addresses.map((a) => a.toLowerCase()),
  );
const holds = (addresses: string[], email: string) =>
  addresses.some((address) => address.toLowerCase() === email.toLowerCase());

async function accountEmail(db: DB, actor: Actor): Promise<string | null> {
  const account = await db.query.user.findFirst({
    columns: { email: true },
    where: eq(schema.user.id, actor.userId),
  });
  return account?.email ?? null;
}

/** Active registrations other accounts made for this account's proved addresses, each with who made it. */
export async function registeredForMe(
  db: DB,
  actor: Actor,
  editionId?: string,
): Promise<Array<Registration & { registrantName: string | null }>> {
  const email = await accountEmail(db, actor);
  if (!email) return [];
  const addresses = await provedAddressesOf(db, email);
  const rows: Array<Registration & { registrantName: string | null }> = [];
  // D1 allows 100 bound values a statement.
  for (const part of chunked(addresses, 80)) {
    const found = await db
      .select({ row: schema.registration, registrantName: schema.user.name })
      .from(schema.registration)
      .innerJoin(schema.user, eq(schema.user.id, schema.registration.registeredById))
      .where(
        and(
          emailIn(part),
          eq(schema.registration.status, "active"),
          ne(schema.registration.registeredById, actor.userId),
          // One handed to the person it is for is theirs to control, not only to see (controlsWhere).
          eq(schema.registration.heldByAttendee, false),
          editionId ? eq(schema.registration.editionId, editionId) : undefined,
        ),
      );
    rows.push(...found.map((f) => ({ ...f.row, registrantName: f.registrantName })));
  }
  return rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/** Whether this active registration, made by another account, is for the account's own address. */
export async function isAttendee(db: DB, actor: Actor, row: Registration): Promise<boolean> {
  if (row.status !== "active" || row.registeredById === actor.userId || row.heldByAttendee) {
    return false;
  }
  const email = await accountEmail(db, actor);
  if (!email) return false;
  return holds(await provedAddressesOf(db, email), row.email);
}

/** The account's own proved addresses (sign-in and confirmed), for matching registrations that are for them. */
async function provedOf(db: DB, actor: Actor): Promise<string[]> {
  const email = await accountEmail(db, actor);
  return email ? await provedAddressesOf(db, email) : [];
}

/**
 * Which registrations an account controls (changes, cancels, pays): those it made, except one handed to the person it is
 * for; and one handed to that person when the account's own proved address is the one on it. Whoever registered a handed
 * registration keeps only its receipt (handedOver).
 */
export async function controlsWhere(db: DB, actor: Actor) {
  // The registrations handed to the person, found a chunk of their addresses at a time (an account with many proved
  // addresses would not fit one statement), so none is left out.
  const heldIds: string[] = [];
  const addresses = [...new Set((await provedOf(db, actor)).map((a) => a.toLowerCase()))];
  for (const part of chunked(addresses, 80)) {
    const found = await db
      .select({ id: schema.registration.id })
      .from(schema.registration)
      .where(and(eq(schema.registration.heldByAttendee, true), emailIn(part)));
    heldIds.push(...found.map((r) => r.id));
  }
  return or(
    and(
      eq(schema.registration.registeredById, actor.userId),
      eq(schema.registration.heldByAttendee, false),
    ),
    ...chunked(heldIds, 80).map((part) => inArray(schema.registration.id, part)),
  );
}

/** Whether the account controls this registration. */
export async function controls(db: DB, actor: Actor, row: Registration): Promise<boolean> {
  if (!row.heldByAttendee) return row.registeredById === actor.userId;
  return holds(await provedOf(db, actor), row.email);
}

/** What the account made and handed over to the person it was for, for the receipt it keeps. No answers, ticket or name. */
export async function handedOver(db: DB, actor: Actor) {
  const rows = await db
    .select()
    .from(schema.registration)
    .where(
      and(
        eq(schema.registration.registeredById, actor.userId),
        eq(schema.registration.heldByAttendee, true),
        eq(schema.registration.status, "active"),
      ),
    );
  const mine = await provedOf(db, actor);
  const kept = rows.filter((row) => !holds(mine, row.email));
  const editions = kept.length
    ? await db
        .select({ id: schema.edition.id, name: schema.edition.name, slug: schema.edition.slug })
        .from(schema.edition)
        .where(inList(schema.edition.id, [...new Set(kept.map((r) => r.editionId))]))
    : [];
  return kept.map((row) => ({
    id: row.id,
    editionId: row.editionId,
    edition: editions.find((e) => e.id === row.editionId) ?? null,
    totalCents: row.totalCents,
    paymentStatus: row.paymentStatus,
    balanceCents: row.balanceCents,
    currency: row.currency,
    status: row.status,
  }));
}
