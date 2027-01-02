import { and, count, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import { type Actor, type DB, ForbiddenError, ValidationError, can } from "./core";
import { runBatch, inList } from "@dustinedwards/site-runtime/d1";
import { fileContact, mergedGroup, onFile, topIn } from "./people-find";
import { schoolReader } from "./people-institutions";
import { waitingLines } from "./people-entries";
import { createPeopleMatching } from "./people-match";
import { normalizeName, sameButMiddle, splitPersonName } from "./people-names";

// Loading the branch's membership list (membership rows of kind "list", staged with SQL by scripts/member-list-sql.ts). Each line finds
// its person in this order: (a) its address is on file for a person, proved or only imported: that person; (b) its name
// is a person's and its school fits theirs, by the rule the printed records use (people-match.ts): that person; (c) a
// name on file at a school that does not fit is left for the review page, not joined; (d) a name nobody has makes a new
// person. A line with a person is a membership from the day the list was received for a year. Its address is then filed
// on the person as an imported contact: never verified, so it signs nobody in (people-find provesIdentity) until its
// owner proves it.

export interface MemberListReport {
  /** Lines whose address was already on file. */
  byEmail: number;
  /** Lines whose name and school fit a person on file. */
  byNameAndSchool: number;
  /** People made for names nobody had, and the lines that went to them. */
  newPeople: number;
  newPeopleLines: number;
  /** Lines left for the review page, and how many names they make there. */
  toReview: number;
  reviewNames: number;
  /** Lines that became memberships in this run. */
  memberships: number;
  /** Addresses filed on people as imported contacts (a preview counts every line it would match by name). */
  addressesAdded: number;
}

// Only a list row is a line: every query here that does not name one row by its id asks for the kind.
const isLine = eq(schema.membership.kind, "list");

export function createMemberList(db: DB) {
  const matching = createPeopleMatching(db);

  /**
   * Files each loaded line's address on its person as an imported contact, unless the address is on file already. A
   * bounced address is filed too: its mark (undeliverable_address, by address) keeps mail off it, and the record keeps the fact.
   */
  async function fileAddresses(): Promise<number> {
    const rows = await db
      .select({
        id: schema.membership.id,
        personId: schema.membership.personId,
        email: sql<string>`${schema.membership.email}`,
      })
      .from(schema.membership)
      .leftJoin(
        schema.personEmail,
        and(eq(schema.personEmail.email, schema.membership.email), onFile),
      )
      .where(
        and(
          isLine,
          isNotNull(schema.membership.personId),
          eq(schema.membership.emailAdded, false),
          isNull(schema.personEmail.id),
        ),
      );
    const statements: BatchItem<"sqlite">[] = [];
    for (const row of rows) {
      if (!row.personId) continue;
      statements.push(
        fileContact(db, { personId: row.personId, email: row.email }),
        db
          .update(schema.membership)
          .set({ emailAdded: true })
          .where(eq(schema.membership.id, row.id)),
      );
    }
    for (let i = 0; i < statements.length; i += 60) await runBatch(db, statements.slice(i, i + 60));
    return statements.length / 2;
  }

  return {
    /** How many lines are staged, how many are loaded, and how many wait (for a load or for the review page). */
    async memberListSummary(actor: Actor) {
      if (!can(actor, "people")) throw new ForbiddenError();
      const [row] = await db
        .select({ staged: count(), loaded: count(schema.membership.personId) })
        .from(schema.membership)
        .where(isLine);
      const staged = row?.staged ?? 0;
      const loaded = row?.loaded ?? 0;
      return { staged, loaded, waiting: staged - loaded };
    },

    /**
     * Loads the staged lines no earlier run loaded: finds each one's person and files its address. Safe to run again: a
     * loaded line is never read twice, so a second run adds nothing. dryRun counts the same and writes nothing.
     */
    async loadMemberList(
      actor: Actor,
      options: { dryRun?: boolean } = {},
    ): Promise<MemberListReport> {
      if (!can(actor, "people")) throw new ForbiddenError();
      const dryRun = options.dryRun ?? false;
      const [pending, filed, people] = await Promise.all([
        db
          .select({ id: schema.membership.id, email: sql<string>`${schema.membership.email}` })
          .from(schema.membership)
          .where(and(isLine, isNull(schema.membership.personId))),
        db
          .select({ email: schema.personEmail.email, personId: schema.personEmail.personId })
          .from(schema.personEmail)
          .where(onFile),
        db
          .select({ id: schema.person.id, mergedIntoId: schema.person.mergedIntoId })
          .from(schema.person),
      ]);
      const parent = new Map(people.map((p) => [p.id, p.mergedIntoId]));
      const holder = new Map(filed.map((e) => [e.email, e.personId]));
      // (a) the address decides: the person it is on file for, or the one that person was merged into.
      const statements: BatchItem<"sqlite">[] = [];
      for (const row of pending) {
        const personId = holder.get(row.email);
        if (!personId) continue;
        statements.push(
          db
            .update(schema.membership)
            .set({ personId: topIn(parent, personId) })
            // Only a line still waiting: one another officer joined to someone meanwhile is left with them.
            .where(and(eq(schema.membership.id, row.id), isNull(schema.membership.personId))),
        );
      }
      if (!dryRun) {
        for (let i = 0; i < statements.length; i += 60) {
          await runBatch(db, statements.slice(i, i + 60));
        }
      }
      // (b), (c) and (d): the rest by name and school.
      const named = await matching.linkMemberList(actor, dryRun);
      const byEmail = statements.length;
      const addressesAdded = dryRun ? named.linked : await fileAddresses();
      return {
        byEmail,
        byNameAndSchool: named.joined,
        newPeople: named.created,
        newPeopleLines: named.linked - named.joined,
        toReview: pending.length - byEmail - named.linked,
        reviewNames: named.toReview,
        memberships: byEmail + named.linked,
        addressesAdded,
      };
    },

    /**
     * The people on file under each of these names (merged people by whoever they went into), with the school on their
     * record: what the review page shows beside a waiting name, so an admin can say it is that person.
     */
    async peopleNamed(actor: Actor, names: string[]) {
      if (!can(actor, "people")) throw new ForbiddenError();
      const keys = [...new Set(names.map(normalizeName).filter(Boolean))];
      const out = new Map<string, { id: string; name: string; institution: string | null }[]>();
      if (keys.length === 0) return out;
      const [rows, people] = await Promise.all([
        db
          .select({
            personId: schema.personName.personId,
            normalized: schema.personName.normalized,
          })
          .from(schema.personName),
        db
          .select({
            id: schema.person.id,
            mergedIntoId: schema.person.mergedIntoId,
            name: schema.person.displayName,
            institution: schema.person.institution,
          })
          .from(schema.person),
      ]);
      // A name on file that differs only by a middle name or initial is offered too ("Kit R. Ashby" beside "Kit
      // Ashby"), found through its first and last word.
      const ends = (key: string) => {
        const words = key.split(" ");
        return `${words[0]} ${words.at(-1)}`;
      };
      const wanted = new Map<string, string[]>();
      for (const key of keys) wanted.set(ends(key), [...(wanted.get(ends(key)) ?? []), key]);
      const parent = new Map(people.map((p) => [p.id, p.mergedIntoId]));
      const byId = new Map(people.map((p) => [p.id, p]));
      for (const r of rows) {
        for (const key of wanted.get(ends(r.normalized)) ?? []) {
          if (!sameButMiddle(key, r.normalized)) continue;
          const person = byId.get(topIn(parent, r.personId));
          if (!person) continue;
          const list = out.get(key) ?? [];
          if (!list.some((p) => p.id === person.id)) {
            list.push({ id: person.id, name: person.name, institution: person.institution });
          }
          out.set(key, list);
        }
      }
      return out;
    },

    /** The waiting lines under each of these names: what the review page's Same Person answers one at a time. */
    async waitingNamed(actor: Actor, names: string[]) {
      if (!can(actor, "people")) throw new ForbiddenError();
      const keys = new Set(names.map(normalizeName).filter(Boolean));
      const out = new Map<string, { id: string; email: string }[]>();
      for (const { id, email, given, family } of keys.size > 0 ? await waitingLines(db) : []) {
        const key = normalizeName(`${given} ${family}`);
        if (keys.has(key)) out.set(key, [...(out.get(key) ?? []), { id, email }]);
      }
      return out;
    },

    /**
     * The review page's answer for a name on the membership list that is a person on file after all (someone who moved
     * schools, or whose record names none): each waiting line of that name goes to that person, with its address. The
     * person must be on file under that name, or under it with a middle name or initial more or less; the list's spelling
     * is then added to the person's spellings. With `lineId` only that line goes: two people can share a name.
     */
    async linkMemberListPeople(
      actor: Actor,
      name: string,
      personId: string,
      lineId?: string,
    ): Promise<number> {
      if (!can(actor, "people")) throw new ForbiddenError();
      const key = normalizeName(name);
      const people = await db
        .select({ id: schema.person.id, mergedIntoId: schema.person.mergedIntoId })
        .from(schema.person);
      const parent = new Map(people.map((p) => [p.id, p.mergedIntoId]));
      if (!parent.has(personId)) throw new ValidationError("That person is not on file.");
      const target = topIn(parent, personId);
      const named = await db
        .select({ normalized: schema.personName.normalized })
        .from(schema.personName)
        .where(inList(schema.personName.personId, await mergedGroup(db, target)));
      if (!key || !named.some((n) => sameButMiddle(n.normalized, key))) {
        throw new ValidationError("That person is not on file under this name.");
      }
      const newSpelling = !named.some((n) => n.normalized === key);
      const rows = (await waitingLines(db)).filter(
        (r) => normalizeName(`${r.given} ${r.family}`) === key && (lineId ?? r.id) === r.id,
      );
      if (rows.length === 0)
        throw new ValidationError("No waiting line of the list has that name.");
      const statements: BatchItem<"sqlite">[] = rows.map((row) =>
        db
          .update(schema.membership)
          .set({ personId: target, spellingAdded: newSpelling })
          .where(and(eq(schema.membership.id, row.id), isNull(schema.membership.personId))),
      );
      if (newSpelling) {
        const printed = `${rows[0].given.trim()} ${rows[0].family.trim()}`;
        statements.push(
          db
            .insert(schema.personName)
            .values({ personId: target, name: printed, normalized: key })
            .onConflictDoNothing(),
        );
      }
      await runBatch(db, statements);
      await fileAddresses();
      return rows.length;
    },

    /** The membership list's lines a person holds, for their admin page: each can be taken off them again. */
    async linesOf(actor: Actor, personId: string) {
      if (!can(actor, "people")) throw new ForbiddenError();
      return db
        .select({
          id: schema.membership.id,
          batch: schema.membership.batch,
          givenName: sql<string>`${schema.membership.givenName}`,
          familyName: sql<string>`${schema.membership.familyName}`,
          category: schema.membership.category,
          affiliation: schema.membership.affiliation,
          personCreated: schema.membership.personCreated,
        })
        .from(schema.membership)
        .where(and(isLine, eq(schema.membership.personId, personId)))
        .orderBy(schema.membership.batch);
    },

    /**
     * Undoes a join that was wrong: the line leaves the person and waits on the review page again, and the address and
     * the spelling the join filed on them are taken off. A line that made its person is not joined (merge that person instead), and one
     * whose address the person had already, or has proved since, is theirs by that address.
     */
    async unlinkMemberListLine(actor: Actor, entryId: string): Promise<void> {
      if (!can(actor, "people")) throw new ForbiddenError();
      const [line] = await db
        .select({
          personId: schema.membership.personId,
          email: sql<string>`${schema.membership.email}`,
          emailAdded: schema.membership.emailAdded,
          personCreated: schema.membership.personCreated,
          spellingAdded: schema.membership.spellingAdded,
          given: sql<string>`${schema.membership.givenName}`,
          family: sql<string>`${schema.membership.familyName}`,
        })
        .from(schema.membership)
        .where(and(isLine, eq(schema.membership.id, entryId)));
      if (!line?.personId) throw new ValidationError("That line is not joined to anyone.");
      if (line.personCreated) {
        throw new ValidationError(
          "This line made this person. If they are someone already on file, merge them into that person.",
        );
      }
      const [address] = await db
        .select({
          id: schema.personEmail.id,
          personId: schema.personEmail.personId,
          verified: schema.personEmail.verified,
          source: schema.personEmail.source,
        })
        .from(schema.personEmail)
        .where(eq(schema.personEmail.email, line.email));
      const filedByJoin =
        line.emailAdded &&
        address?.personId === line.personId &&
        address.source === "imported" &&
        !address.verified;
      if (address?.personId === line.personId && !filedByJoin) {
        throw new ValidationError(
          "This line's address is on file for this person apart from the list, so the line stays with them.",
        );
      }
      // The spelling the join added goes too, unless another line the join brought still holds it.
      const key = normalizeName(`${line.given} ${line.family}`);
      const others = line.spellingAdded
        ? (
            await db
              .select({
                id: schema.membership.id,
                given: sql<string>`${schema.membership.givenName}`,
                family: sql<string>`${schema.membership.familyName}`,
              })
              .from(schema.membership)
              .where(
                and(
                  eq(schema.membership.personId, line.personId),
                  eq(schema.membership.spellingAdded, true),
                ),
              )
          ).filter((r) => r.id !== entryId && normalizeName(`${r.given} ${r.family}`) === key)
        : [];
      const dropSpelling = line.spellingAdded && others.length === 0;
      await runBatch(db, [
        ...(filedByJoin && address
          ? [
              db.delete(schema.personEmail).where(
                and(
                  eq(schema.personEmail.id, address.id),
                  // Still the unproved address the join filed: one its owner proved meanwhile stays.
                  eq(schema.personEmail.verified, false),
                  eq(schema.personEmail.source, "imported"),
                ),
              ),
            ]
          : []),
        ...(dropSpelling
          ? [
              db
                .delete(schema.personName)
                .where(
                  and(
                    eq(schema.personName.personId, line.personId),
                    eq(schema.personName.normalized, key),
                  ),
                ),
            ]
          : []),
        db
          .update(schema.membership)
          .set({ personId: null, emailAdded: false, spellingAdded: false })
          .where(eq(schema.membership.id, entryId)),
      ]);
    },

    /**
     * The review page's answer for a name on the membership list that is not the person on file: each waiting line of
     * that name becomes a new person, with its membership and address. Two such people who are one can be merged later.
     */
    async addMemberListPeople(actor: Actor, name: string): Promise<number> {
      if (!can(actor, "people")) throw new ForbiddenError();
      const key = normalizeName(name);
      const rows = (await waitingLines(db)).filter(
        (r) => key && normalizeName(`${r.given} ${r.family}`) === key,
      );
      if (rows.length === 0)
        throw new ValidationError("No waiting line of the list has that name.");
      const read = await schoolReader(db);
      const statements: BatchItem<"sqlite">[] = [];
      for (const row of rows) {
        const personId = crypto.randomUUID();
        const display = `${row.given.trim()} ${row.family.trim()}`;
        statements.push(
          db.insert(schema.person).values({
            id: personId,
            displayName: display,
            ...splitPersonName(display),
            institution: read(row.affiliation, [row.email]).printed || null,
          }),
          db.insert(schema.personName).values({ personId, name: display, normalized: key }),
          db
            .update(schema.membership)
            .set({ personId, personCreated: true })
            // Still waiting: a line someone joined to a person meanwhile keeps that person.
            .where(and(eq(schema.membership.id, row.id), isNull(schema.membership.personId))),
        );
      }
      await runBatch(db, statements);
      await fileAddresses();
      return rows.length;
    },
  };
}
