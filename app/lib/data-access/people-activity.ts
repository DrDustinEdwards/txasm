import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { and, eq, inArray, isNull, max, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { DB } from "./core";

// When a person was last active: the later of the last meeting an address of theirs was used for (person_email.last_used_at,
// set by an outside list's import) and the start of the last meeting they registered for or presented at. A person merged
// into another counts for the one they were merged into, so the answer is by the top person.

/** The ids that fold into `id`: itself and every person merged into it, however deep. */
export async function mergedGroup(db: DB, id: string): Promise<string[]> {
  const group = [id];
  for (let i = 0; i < group.length && group.length < 200; i += 1) {
    const from = await db
      .select({ id: schema.person.id })
      .from(schema.person)
      .where(eq(schema.person.mergedIntoId, group[i]));
    for (const row of from) if (!group.includes(row.id)) group.push(row.id);
  }
  return group;
}

/**
 * The last-active time (ms) of each top person who has one. With `only` it reads just that person's group; without, everyone
 * (the members export). A person with no dated address, registration or presentation is absent.
 */
export async function lastActive(db: DB, only?: string): Promise<Map<string, number>> {
  const group = only ? await mergedGroup(db, only) : null;
  const scoped = (column: SQLiteColumn) => (group ? inArray(column, group) : undefined);
  const [addresses, registered, presented, merged] = await Promise.all([
    db
      .select({ personId: schema.personEmail.personId, at: max(schema.personEmail.lastUsedAt) })
      .from(schema.personEmail)
      .where(scoped(schema.personEmail.personId))
      .groupBy(schema.personEmail.personId),
    db
      .select({ personId: schema.registration.personId, at: max(schema.edition.meetingStartsAt) })
      .from(schema.registration)
      .innerJoin(schema.edition, eq(schema.edition.id, schema.registration.editionId))
      .where(and(eq(schema.registration.status, "active"), scoped(schema.registration.personId)))
      .groupBy(schema.registration.personId),
    db
      .select({ personId: schema.author.personId, at: max(schema.edition.meetingStartsAt) })
      .from(schema.author)
      .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
      .innerJoin(schema.edition, eq(schema.edition.id, schema.abstract.editionId))
      .where(
        and(
          eq(schema.author.isPresenting, true),
          eq(schema.abstract.status, "accepted"),
          isNull(schema.abstract.withdrawnAt),
          scoped(schema.author.personId),
        ),
      )
      .groupBy(schema.author.personId),
    db
      .select({ id: schema.person.id, into: schema.person.mergedIntoId })
      .from(schema.person)
      .where(sql`${schema.person.mergedIntoId} is not null`),
  ]);
  const parent = new Map(merged.map((m) => [m.id, m.into as string]));
  const top = (id: string) => {
    let current = id;
    for (let hops = 0; hops < 20 && parent.has(current); hops += 1) current = parent.get(current)!;
    return current;
  };
  const latest = new Map<string, number>();
  for (const row of [...addresses, ...registered, ...presented]) {
    const at = row.at ? Number(row.at instanceof Date ? row.at.getTime() : row.at) : 0;
    if (!row.personId || !at) continue;
    const id = top(row.personId);
    if (at > (latest.get(id) ?? 0)) latest.set(id, at);
  }
  return latest;
}

/** Whether a last-active time falls inside the settings' active window (months back from now). */
export function isActive(at: number | null | undefined, months: number, now = Date.now()): boolean {
  if (!at) return false;
  const since = new Date(now);
  since.setUTCMonth(since.getUTCMonth() - months);
  return at >= since.getTime();
}
