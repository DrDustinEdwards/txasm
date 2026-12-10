import { and, eq, ne } from "drizzle-orm";
import { chunked, inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import type { Actor, DB } from "./core";
import { provedAddressesOf } from "./people-find";

// The person a registration is for, when another account made it (a professor registering a student). The attendee
// sees it and answers for themselves; paying, changing and canceling stay with the account that made it. An address
// is the attendee's only when it is proved: the one they sign in with, or one confirmed on their record. A typed or
// imported address nobody confirmed is a claim and shows them nothing.

type Registration = typeof schema.registration.$inferSelect;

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
          inList(schema.registration.email, part),
          eq(schema.registration.status, "active"),
          ne(schema.registration.registeredById, actor.userId),
          editionId ? eq(schema.registration.editionId, editionId) : undefined,
        ),
      );
    rows.push(...found.map((f) => ({ ...f.row, registrantName: f.registrantName })));
  }
  return rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/** Whether this active registration, made by another account, is for the account's own address. */
export async function isAttendee(db: DB, actor: Actor, row: Registration): Promise<boolean> {
  if (row.status !== "active" || row.registeredById === actor.userId) return false;
  const email = await accountEmail(db, actor);
  if (!email) return false;
  return (await provedAddressesOf(db, email)).includes(row.email);
}
