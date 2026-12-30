import { eq, inArray, isNotNull, sql } from "drizzle-orm";
import { isEmail } from "@dustinedwards/site-runtime/email";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import { type Actor, type DB, ForbiddenError, can } from "./core";
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { fileContact, onFile, topIn } from "./people-find";
import { normalizeName } from "./people-names";

// Attaching imported contact addresses (migration 0065). An operator stages rows from an outside list in contact_import with
// SQL; this finds each row's person and files the address under them as a contact: source "imported", never verified, so
// it never signs anyone in (people-find provesIdentity). A person is found two ways, never by a name alone: the abstract of
// that meeting with the same title and an author of the same name, or an address already on file. A contact neither finds
// and whose name no person has is a new person, so everyone on the list is in the member database; one whose name a person
// already has is left for a person to look at (the review page), since a shared name is not proof of one human.

type Staged = typeof schema.contactImport.$inferSelect;

export type ImportOutcome =
  | { kind: "attach"; personId: string; at: Date | null }
  | { kind: "create"; personId: string; at: Date | null }
  | { kind: "update"; personId: string; at: Date | null }
  | { kind: "unchanged"; personId: string }
  | { kind: "unmatched"; reason: string }
  | { kind: "conflict"; reason: string };

type ImportProblem = { row: Staged; kind: "unmatched" | "conflict"; reason: string };

export interface ImportReport {
  /** People made for contacts no person fits. */
  created: number;
  attached: number;
  updated: number;
  unchanged: number;
  unmatched: number;
  conflicts: number;
}

/** A title as compared: no markup, accents, case or punctuation. */
function normalizeTitle(title: string): string {
  return title
    .replace(/<[^>]*>/g, " ")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const address = (email: string) => email.trim().toLowerCase();

async function plan(db: DB): Promise<Array<{ row: Staged; outcome: ImportOutcome }>> {
  const rows = await db.select().from(schema.contactImport).orderBy(schema.contactImport.createdAt);
  if (rows.length === 0) return [];
  const editionIds = [...new Set(rows.flatMap((r) => (r.editionId ? [r.editionId] : [])))];
  const inMeetings = editionIds.length ? editionIds : [""];
  // Every read the plan needs, side by side: one after another, each was a trip to the database the page waited on.
  const [editions, abstracts, emails, merged, names, authors] = await Promise.all([
    db
      .select({ id: schema.edition.id, startsAt: schema.edition.meetingStartsAt })
      .from(schema.edition)
      .where(inArray(schema.edition.id, inMeetings)),
    db
      .select({
        id: schema.abstract.id,
        editionId: schema.abstract.editionId,
        title: schema.abstract.title,
      })
      .from(schema.abstract)
      .where(inArray(schema.abstract.editionId, inMeetings)),
    db.select().from(schema.personEmail).where(onFile),
    // Who each merged person now is, read once: asking person by person cost one database trip each.
    db
      .select({ id: schema.person.id, mergedIntoId: schema.person.mergedIntoId })
      .from(schema.person)
      .where(isNotNull(schema.person.mergedIntoId)),
    db.select({ n: schema.personName.normalized }).from(schema.personName),
    db
      .select({
        abstractId: schema.author.abstractId,
        first: schema.author.firstName,
        last: schema.author.lastName,
        personId: schema.author.personId,
      })
      .from(schema.author)
      .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
      .where(inArray(schema.abstract.editionId, inMeetings)),
  ]);
  const namesTaken = new Set(names.map((r) => r.n));
  // New people made in this run, by name, so two addresses of one name make one person: but only when the rows share
  // a school or the same meeting's abstract. A name alone is not proof, since a person's address lets them see and
  // change that person's registrations, and two people can share a name.
  const fresh = new Map<string, { id: string; rows: Staged[] }>();
  const school = (row: Staged) => normalizeName(row.institution ?? "");
  const titleOf = (row: Staged) => normalizeTitle(row.abstractTitle);
  const sameWork = (a: Staged, b: Staged) =>
    !!a.editionId && a.editionId === b.editionId && titleOf(a) === titleOf(b);
  const samePerson = (a: Staged, b: Staged) =>
    (school(a) !== "" && school(a) === school(b)) || sameWork(a, b);

  const startOf = new Map(editions.map((e) => [e.id, e.startsAt]));
  const byTitle = new Map<string, string[]>(); // edition + title -> abstract ids
  for (const a of abstracts) {
    const key = `${a.editionId}|${normalizeTitle(a.title)}`;
    byTitle.set(key, [...(byTitle.get(key) ?? []), a.id]);
  }
  const byMeeting = new Map<string, string[]>(); // edition -> abstract ids
  for (const a of abstracts)
    byMeeting.set(a.editionId, [...(byMeeting.get(a.editionId) ?? []), a.id]);
  const byAbstract = new Map<string, typeof authors>();
  for (const a of authors)
    byAbstract.set(a.abstractId, [...(byAbstract.get(a.abstractId) ?? []), a]);
  // The addresses as they will stand while this runs, so two staged rows for one address agree.
  const filed = new Map(emails.map((e) => [e.email, { personId: e.personId, at: e.lastUsedAt }]));
  const parent = new Map(merged.map((p) => [p.id, p.mergedIntoId]));
  const top = (id: string) => topIn(parent, id);

  const planned: Array<{ row: Staged; outcome: ImportOutcome }> = [];
  for (const row of rows) {
    const email = address(row.email);
    if (!isEmail(email)) {
      planned.push({ row, outcome: { kind: "unmatched", reason: "Not an email address." } });
      continue;
    }
    const at = (row.editionId ? startOf.get(row.editionId) : null) ?? null;
    // (a) the author of that meeting's abstract with this title and this name
    const name = normalizeName(`${row.givenName} ${row.familyName}`);
    const found = new Set<string>();
    for (const id of byTitle.get(`${row.editionId}|${normalizeTitle(row.abstractTitle)}`) ?? []) {
      for (const a of byAbstract.get(id) ?? []) {
        if (a.personId && normalizeName(`${a.first} ${a.last}`) === name)
          found.add(top(a.personId));
      }
    }
    // (a2) the title is spelled another way in the outside list: the one person who is an author under this name at
    // that meeting, on any of its abstracts
    if (found.size === 0) {
      for (const id of byMeeting.get(row.editionId ?? "") ?? []) {
        for (const a of byAbstract.get(id) ?? []) {
          if (a.personId && normalizeName(`${a.first} ${a.last}`) === name)
            found.add(top(a.personId));
        }
      }
    }
    let personId: string | null = null;
    if (found.size > 1) {
      planned.push({ row, outcome: { kind: "unmatched", reason: "More than one person fits." } });
      continue;
    }
    if (found.size === 1) personId = [...found][0];
    // (b) an address already on file
    const held = filed.get(email);
    if (!personId && held) personId = top(held.personId);
    const namesake = personId ? undefined : fresh.get(name);
    if (namesake && !namesake.rows.some((other) => samePerson(other, row))) {
      planned.push({
        row,
        outcome: {
          kind: "unmatched",
          reason:
            "Another address in this list has this name, with a different school and abstract: link it on the review page.",
        },
      });
      continue;
    }
    if (namesake) {
      personId = namesake.id;
      namesake.rows.push(row);
    } else if (!personId) {
      const named =
        row.givenName.replace(/[^\p{L}]/gu, "") && row.familyName.replace(/[^\p{L}]/gu, "");
      if (row.editionId && named && name && !namesTaken.has(name)) {
        const id = crypto.randomUUID();
        fresh.set(name, { id, rows: [row] });
        filed.set(email, { personId: id, at });
        planned.push({ row, outcome: { kind: "create", personId: id, at } });
        continue;
      }
      planned.push({
        row,
        outcome: {
          kind: "unmatched",
          reason: !row.editionId
            ? "No meeting is named."
            : !named
              ? "The list gives no full name."
              : "A person with this name is on file but nothing ties this address to them: link it on the review page.",
        },
      });
      continue;
    }
    if (!held) {
      filed.set(email, { personId, at });
      planned.push({ row, outcome: { kind: "attach", personId, at } });
    } else if (top(held.personId) !== personId) {
      planned.push({
        row,
        outcome: { kind: "conflict", reason: "The address belongs to another person." },
      });
    } else if (at && (!held.at || at > held.at)) {
      filed.set(email, { personId: held.personId, at });
      planned.push({ row, outcome: { kind: "update", personId: held.personId, at } });
    } else {
      planned.push({ row, outcome: { kind: "unchanged", personId } });
    }
  }
  return planned;
}

export function createPeopleImport(db: DB) {
  return {
    /** Files each staged address under its person. Safe to run again: a second run changes nothing. */
    async attachImportedAddresses(actor: Actor): Promise<ImportReport> {
      if (!can(actor, "people")) throw new ForbiddenError();
      const planned = await plan(db);
      // One row's statements (a new person, their name and their address) stay in one batch: a batch that fails then
      // never leaves a person made with no address.
      const batches: BatchItem<"sqlite">[][] = [[]];
      const report: ImportReport = {
        created: 0,
        attached: 0,
        updated: 0,
        unchanged: 0,
        unmatched: 0,
        conflicts: 0,
      };
      for (const { row, outcome } of planned) {
        const email = address(row.email);
        const statements: BatchItem<"sqlite">[] = [];
        if (outcome.kind === "create") {
          const display = `${row.givenName.trim()} ${row.familyName.trim()}`;
          report.created += 1;
          statements.push(
            db.insert(schema.person).values({
              id: outcome.personId,
              displayName: display,
              givenName: row.givenName.trim(),
              familyName: row.familyName.trim(),
              institution: row.institution?.trim() || null,
            }),
            db
              .insert(schema.personName)
              .values({
                personId: outcome.personId,
                name: display,
                normalized: normalizeName(display),
              })
              .onConflictDoNothing(),
          );
        }
        if (outcome.kind === "attach" || outcome.kind === "create") {
          report.attached += 1;
          statements.push(
            fileContact(db, { personId: outcome.personId, email, lastUsedAt: outcome.at }),
          );
        } else if (outcome.kind === "update") {
          report.updated += 1;
          statements.push(
            db
              .update(schema.personEmail)
              .set({ lastUsedAt: outcome.at })
              .where(eq(schema.personEmail.email, email)),
          );
        } else if (outcome.kind === "unchanged") report.unchanged += 1;
        else if (outcome.kind === "unmatched") report.unmatched += 1;
        else report.conflicts += 1;
        if (batches.at(-1)!.length + statements.length > 60) batches.push([]);
        batches.at(-1)!.push(...statements);
      }
      for (const batch of batches) await runBatch(db, batch);
      return report;
    },

    /** How many rows are staged, so the page can say there is nothing to attach. */
    async stagedCount(actor: Actor): Promise<number> {
      if (!can(actor, "people")) throw new ForbiddenError();
      const [row] = await db.select({ n: sql<number>`count(*)` }).from(schema.contactImport);
      return row?.n ?? 0;
    },

    /** The staged rows that cannot be attached as they stand, a page of them: unmatched, then conflicts. */
    async importProblems(actor: Actor, page: number, perPage: number) {
      if (!can(actor, "people")) throw new ForbiddenError();
      const problems: ImportProblem[] = (await plan(db)).flatMap(({ row, outcome }) =>
        outcome.kind === "unmatched" || outcome.kind === "conflict"
          ? [{ row, kind: outcome.kind, reason: outcome.reason }]
          : [],
      );
      problems.sort((a, b) => Number(a.kind === "conflict") - Number(b.kind === "conflict"));
      const total = problems.length;
      // A page past the end shows the last page, as the pager does.
      const at = Math.min(Math.max(page, 1), Math.max(1, Math.ceil(total / perPage)));
      return { total, problems: problems.slice((at - 1) * perPage, at * perPage) };
    },
  };
}
