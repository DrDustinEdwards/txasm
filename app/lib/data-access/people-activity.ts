import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { and, eq, isNull, max, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import type { DB } from "./core";
import { topIn } from "./people-find";
import type { EditionStatus, MeetingTie } from "../vocab";
import { realMeeting } from "./real-only";

// When a person was last active: the later of the last meeting an address of theirs was used for (person_email.last_used_at,
// set by an outside list's import) and the start of the last meeting they registered for or presented at. A person merged
// into another counts for the one they were merged into, so the answer is by the top person.

/** The ids that fold into `id`: itself and every person merged into it, however deep. */
async function mergedGroup(db: DB, id: string): Promise<string[]> {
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
  const scoped = (column: SQLiteColumn) => (group ? inList(column, group) : undefined);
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
      .where(
        and(
          realMeeting,
          eq(schema.registration.status, "active"),
          scoped(schema.registration.personId),
        ),
      )
      .groupBy(schema.registration.personId),
    db
      .select({ personId: schema.author.personId, at: max(schema.edition.meetingStartsAt) })
      .from(schema.author)
      .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
      .innerJoin(schema.edition, eq(schema.edition.id, schema.abstract.editionId))
      .where(
        and(
          realMeeting,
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
  const top = (id: string) => topIn(parent, id);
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

export interface MeetingAttended {
  editionId: string;
  slug: string;
  name: string;
  startsAt: Date | null;
  status: EditionStatus;
  ties: MeetingTie[];
}

/**
 * Every meeting the record ties a person to, newest first, each with how it is known: a registration, an accepted abstract
 * they presented or co-wrote, service (organizer, judge and the rest), or a row of an outside list (Oxford Abstracts) whose
 * address is theirs. A person merged into this one counts. Attending without any of these leaves no trace, so a meeting
 * can be missing; the list never adds one it cannot show a reason for.
 */
export async function meetingsAttended(db: DB, id: string): Promise<MeetingAttended[]> {
  const group = await mergedGroup(db, id);
  const editionCols = {
    editionId: schema.edition.id,
    slug: schema.edition.slug,
    name: schema.edition.name,
    startsAt: schema.edition.meetingStartsAt,
    year: schema.edition.year,
    season: schema.edition.season,
    status: schema.edition.status,
  };
  const [registered, authored, served, listed] = await Promise.all([
    db
      .select(editionCols)
      .from(schema.registration)
      .innerJoin(schema.edition, eq(schema.edition.id, schema.registration.editionId))
      .where(
        and(
          realMeeting,
          eq(schema.registration.status, "active"),
          inList(schema.registration.personId, group),
        ),
      ),
    db
      .select({ ...editionCols, presenting: schema.author.isPresenting })
      .from(schema.author)
      .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
      .innerJoin(schema.edition, eq(schema.edition.id, schema.abstract.editionId))
      .where(
        and(
          realMeeting,
          eq(schema.abstract.status, "accepted"),
          isNull(schema.abstract.withdrawnAt),
          inList(schema.author.personId, group),
        ),
      ),
    db
      .select(editionCols)
      .from(schema.meetingRole)
      .innerJoin(schema.edition, eq(schema.edition.id, schema.meetingRole.editionId))
      .where(and(realMeeting, inList(schema.meetingRole.personId, group))),
    db
      .select({ ...editionCols, role: schema.contactImport.role })
      .from(schema.contactImport)
      .innerJoin(schema.edition, eq(schema.edition.id, schema.contactImport.editionId))
      .innerJoin(
        schema.personEmail,
        eq(schema.personEmail.email, sql`lower(trim(${schema.contactImport.email}))`),
      )
      .where(inList(schema.personEmail.personId, group)),
  ]);
  type Row = (typeof registered)[number];
  const byEdition = new Map<string, MeetingAttended & { order: number }>();
  const add = (row: Row, tie: MeetingTie) => {
    const seen = byEdition.get(row.editionId) ?? {
      editionId: row.editionId,
      slug: row.slug,
      name: row.name,
      startsAt: row.startsAt,
      status: row.status,
      ties: [],
      order: row.year * 2 + (row.season === "fall" ? 1 : 0),
    };
    if (!seen.ties.includes(tie)) seen.ties.push(tie);
    byEdition.set(row.editionId, seen);
  };
  for (const row of registered) add(row, "registered");
  for (const row of authored) add(row, row.presenting ? "presented" : "coauthored");
  for (const row of served) add(row, "served");
  for (const row of listed) {
    add(
      row,
      row.role === "presenting"
        ? "listed_presenting"
        : row.role === "coauthor"
          ? "listed_coauthor"
          : "submitted",
    );
  }
  return [...byEdition.values()]
    .sort((a, b) => b.order - a.order)
    .map(({ order: _order, ...meeting }) => meeting);
}
