import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import { topIn } from "./people-find";
import { createInstitutionAliases, institutionReader } from "./people-institutions";
import { type Actor, type DB, ForbiddenError, can, runBatch } from "./core";
import { type Coauthors, LINKABLE_STATUSES, loadCoauthors } from "./people-coauthors";
import {
  compatible,
  initialOnly,
  institutionKey,
  namedInstitution,
  normalizeName,
  splitPersonName,
} from "./people-names";
import { mostCommon, type NameSuggestion, suggestionsFor } from "./people-suggestions";
import { inRealMeeting, realMeeting } from "./real-only";

// Matching printed names to people. Cautious by design (the design doc, "Matching old names to people"): the same full
// name with a compatible institution links by itself; a name at institutions that do not fit, a middle name or initial,
// or a near spelling is reported for an admin and writes nothing. Printed text is never changed, only a pointer set.

type Source = "officer" | "award" | "mentor" | "author" | "served";

interface Entry {
  source: Source;
  id: string;
  name: string;
  key: string;
  institution: string; // institutionKey, for comparing
  printedInstitution: string; // as printed, for the person's institution
  /** A mentor field that names several people ("A/B", "A and B"): never matched, only reported. */
  several?: boolean;
}

export interface LinkReport {
  created: number;
  linked: number;
  /** Names with only an initial for a first name: never matched, since "A Torres" is many people. */
  skipped: number;
  /** How many groups need a person's eye; suggestions lists the first 200. */
  toReview: number;
  suggestions: NameSuggestion[];
}

export interface AwardLinkReport {
  linked: number;
  /** Recipients whose name matches more than one abstract that year. */
  ambiguous: number;
  /** Recipients with no abstract by that name that year (a career award, say). */
  unmatched: number;
}

// What separates two people in one printed mentor field: "Garsin/Lorenz", "Mak and Romeo", "A & B", "A; B".
const SEVERAL_PEOPLE = /[/&;]|\sand\s/i;

function entry(
  source: Source,
  id: string,
  name: string | null,
  institution: string | null,
): Entry | null {
  const trimmed = (name ?? "").trim();
  const key = normalizeName(trimmed);
  if (!key) return null;
  return {
    source,
    id,
    name: trimmed,
    key,
    institution: institutionKey(namedInstitution(institution)),
    printedInstitution: (institution ?? "").trim(),
    ...(source === "mentor" && SEVERAL_PEOPLE.test(trimmed) ? { several: true } : {}),
  };
}

async function officerEntries(db: DB): Promise<Entry[]> {
  const officers = await db
    .select({
      id: schema.branchOfficer.id,
      name: schema.branchOfficer.name,
      institution: schema.branchOfficer.affiliation,
    })
    .from(schema.branchOfficer)
    .where(isNull(schema.branchOfficer.personId));
  const awards = await db
    .select({
      id: schema.awardRecipient.id,
      name: schema.awardRecipient.personName,
      institution: schema.awardRecipient.institution,
      mentor: schema.awardRecipient.mentor,
      personId: schema.awardRecipient.personId,
      mentorPersonId: schema.awardRecipient.mentorPersonId,
    })
    .from(schema.awardRecipient)
    .where(inRealMeeting(schema.awardRecipient.editionId));
  // Rows of who served at a meeting (meeting_role) that no email linked.
  const served = await db
    .select({
      id: schema.meetingRole.id,
      name: schema.meetingRole.name,
      institution: schema.meetingRole.institution,
    })
    .from(schema.meetingRole)
    .where(and(inRealMeeting(schema.meetingRole.editionId), isNull(schema.meetingRole.personId)));
  const out: (Entry | null)[] = [];
  for (const r of served) out.push(entry("served", r.id, r.name, r.institution));
  for (const r of officers) out.push(entry("officer", r.id, r.name, r.institution));
  for (const r of awards) {
    if (!r.personId) out.push(entry("award", r.id, r.name, r.institution));
    // A mentor is usually at the student's institution: that is the evidence a mentor's name matches the right person.
    if (!r.mentorPersonId) out.push(entry("mentor", r.id, r.mentor, r.institution));
  }
  return out.filter((e): e is Entry => e !== null);
}

// An author's institution is the first affiliation printed for them.
async function authorEntries(db: DB): Promise<Entry[]> {
  const authors = await db
    .select({
      id: schema.author.id,
      firstName: schema.author.firstName,
      lastName: schema.author.lastName,
    })
    .from(schema.author)
    .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
    .where(
      and(
        inRealMeeting(schema.abstract.editionId),
        isNull(schema.author.personId),
        inArray(schema.abstract.status, LINKABLE_STATUSES),
      ),
    );
  const affiliations = await db
    .select({
      authorId: schema.authorAffiliation.authorId,
      institution: schema.affiliation.institution,
      ordinal: schema.affiliation.ordinal,
    })
    .from(schema.authorAffiliation)
    .innerJoin(
      schema.affiliation,
      eq(schema.affiliation.id, schema.authorAffiliation.affiliationId),
    )
    .innerJoin(schema.author, eq(schema.author.id, schema.authorAffiliation.authorId))
    .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
    .where(and(isNull(schema.author.personId), inArray(schema.abstract.status, LINKABLE_STATUSES)))
    .orderBy(asc(schema.affiliation.ordinal));
  const first = new Map<string, string>();
  for (const a of affiliations) if (!first.has(a.authorId)) first.set(a.authorId, a.institution);
  return authors
    .map((a) => entry("author", a.id, `${a.firstName} ${a.lastName}`, first.get(a.id) ?? null))
    .filter((e): e is Entry => e !== null);
}

// `dryRun` reads the same matches and writes nothing, so the names that still need a person's eye can be listed at any
// time, not only in the answer to the run that found them; `keep` is how many suggestions the report carries.
async function matchEntries(
  db: DB,
  all: Entry[],
  pairs: boolean,
  { dryRun = false, keep = 200, coauthors = null as Coauthors | null } = {},
): Promise<LinkReport> {
  // A field naming several people is not one person: it is left unlinked and listed for review.
  const several = all.filter((e) => e.several);
  const single = all.filter((e) => !e.several);
  const entries = single.filter((e) => !initialOnly(e.key));
  const skipped = single.length - entries.length;
  const groups = new Map<string, Entry[]>();
  for (const e of entries) groups.set(e.key, [...(groups.get(e.key) ?? []), e]);

  // A merged person's spellings belong to whoever it was merged into.
  const people = await db
    .select({
      id: schema.person.id,
      mergedIntoId: schema.person.mergedIntoId,
      institution: schema.person.institution,
    })
    .from(schema.person);
  const parent = new Map(people.map((p) => [p.id, p.mergedIntoId]));
  // Each printed line is read down to the institution it names, by its full name where the admin's list has one.
  const read = institutionReader(
    [...all.map((e) => e.printedInstitution), ...people.map((p) => p.institution)],
    await createInstitutionAliases(db).all(),
  );
  for (const e of all)
    ({ printed: e.printedInstitution, key: e.institution } = read(e.printedInstitution));
  const institutionOf = new Map(people.map((p) => [p.id, read(p.institution).key]));
  const top = (id: string) => topIn(parent, id);
  const existing = await db
    .select({ personId: schema.personName.personId, normalized: schema.personName.normalized })
    .from(schema.personName);
  const byKey = new Map<string, Set<string>>();
  for (const r of existing) {
    byKey.set(r.normalized, (byKey.get(r.normalized) ?? new Set()).add(top(r.personId)));
  }

  const blocked = new Set<string>();
  const statements: BatchItem<"sqlite">[] = [];
  const toLink = new Map<string, { source: Source; personId: string; ids: string[] }>();
  let created = 0;
  let linked = 0;

  for (const [key, rows] of groups) {
    const institutions = [...new Set(rows.map((r) => r.institution).filter(Boolean))];
    // A row with no institution printed proves nothing about which person it is: it is never compatible with a name
    // at some institution, only reported for an admin.
    if (rows.some((r) => !r.institution)) {
      blocked.add(key);
      continue;
    }
    const known = byKey.get(key);
    if (known && known.size > 1) {
      blocked.add(key);
      continue;
    }
    const personId = known ? [...known][0] : null;
    // A person with no institution on record (one made from a registration, say) proves nothing either: a same-named
    // row at some institution is not taken for them, only reported.
    if (personId && !institutionOf.get(personId)) {
      blocked.add(key);
      continue;
    }
    // The institutions printed for these rows must fit each other and, when a person already exists, that person.
    const against = personId ? [institutionOf.get(personId)!] : [];
    const all2 = [...institutions, ...against];
    // Institutions that do not fit are still one person when shared co-authors tie them together (someone who moved).
    const fits = all2.every((a) => all2.every((b) => compatible(a, b)));
    if (!fits && !coauthors?.joins(key, (line) => read(line).key, against[0])) {
      blocked.add(key);
      continue;
    }
    let target: string;
    if (personId) {
      target = personId;
    } else {
      target = crypto.randomUUID();
      const display = mostCommon(rows.map((r) => r.name));
      const institution = mostCommon(rows.map((r) => r.printedInstitution).filter(Boolean));
      statements.push(
        db.insert(schema.person).values({
          id: target,
          displayName: display,
          ...splitPersonName(display),
          institution: institution || null,
        }),
      );
      for (const spelling of new Set(rows.map((r) => r.name))) {
        statements.push(
          db
            .insert(schema.personName)
            .values({ personId: target, name: spelling, normalized: key })
            .onConflictDoNothing(),
        );
      }
      created += 1;
    }
    for (const e of rows) {
      linked += 1;
      const slot = `${e.source}:${target}`;
      const group = toLink.get(slot) ?? { source: e.source, personId: target, ids: [] };
      group.ids.push(e.id);
      toLink.set(slot, group);
    }
  }

  // One update per person and kind of row, in chunks that stay under D1's bound-parameter limit.
  for (const { source, personId, ids } of toLink.values()) {
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      if (source === "officer") {
        statements.push(
          db
            .update(schema.branchOfficer)
            .set({ personId })
            .where(inArray(schema.branchOfficer.id, chunk)),
        );
      } else if (source === "award") {
        statements.push(
          db
            .update(schema.awardRecipient)
            .set({ personId })
            .where(inArray(schema.awardRecipient.id, chunk)),
        );
      } else if (source === "mentor") {
        statements.push(
          db
            .update(schema.awardRecipient)
            .set({ mentorPersonId: personId })
            .where(inArray(schema.awardRecipient.id, chunk)),
        );
      } else if (source === "served") {
        statements.push(
          db
            .update(schema.meetingRole)
            .set({ personId })
            .where(inArray(schema.meetingRole.id, chunk)),
        );
      } else {
        statements.push(
          db.update(schema.author).set({ personId }).where(inArray(schema.author.id, chunk)),
        );
      }
    }
  }

  if (!dryRun) {
    for (let i = 0; i < statements.length; i += 60) await runBatch(db, statements.slice(i, i + 60));
  }
  const suggestions = [
    ...suggestionsFor(groups, blocked, pairs),
    ...[...new Set(several.map((e) => e.name))].map((name) => ({
      reason: "several names in one field" as const,
      names: [name],
      institutions: [],
    })),
  ];
  return {
    created,
    linked,
    skipped,
    toReview: suggestions.length,
    suggestions: suggestions.slice(0, keep),
  };
}

export function createPeopleMatching(db: DB) {
  return {
    /**
     * Matches unlinked officer rows, award recipients, mentors and rows of who served at a meeting to people,
     * creating a person where none exists.
     */
    async linkOfficersAndAwardees(actor: Actor): Promise<LinkReport> {
      if (!can(actor, "people")) throw new ForbiddenError();
      return matchEntries(db, await officerEntries(db), true);
    },

    /**
     * The names the matching left for a person to decide, read again without changing anything: the officer, award and
     * mentor names, then the author names. The page behind the "to review" counts.
     */
    async listToReview(actor: Actor) {
      if (!can(actor, "people")) throw new ForbiddenError();
      const options = { dryRun: true, keep: Number.MAX_SAFE_INTEGER };
      return {
        officers: await matchEntries(db, await officerEntries(db), true, options),
        authors: await matchEntries(db, await authorEntries(db), false, {
          ...options,
          coauthors: await loadCoauthors(db),
        }),
      };
    },

    /**
     * How many different printed names are still not linked to a person: the cheap figure for the admin home. It reads
     * the unlinked rows only and never runs the matcher, so it costs a few indexed reads, not the whole pass `listToReview`
     * makes. A name with only an initial for a first name is left out, as the matcher leaves it out too. It can be
     * higher than the review page's total, which also joins near spellings into one suggestion.
     */
    async countUnlinkedNames(actor: Actor): Promise<number> {
      if (!can(actor, "people")) throw new ForbiddenError();
      const names = new Set<string>();
      const add = (name: string | null) => {
        const key = normalizeName((name ?? "").trim());
        if (key && !initialOnly(key)) names.add(key);
      };
      for (const r of await db
        .selectDistinct({ name: schema.branchOfficer.name })
        .from(schema.branchOfficer)
        .where(isNull(schema.branchOfficer.personId)))
        add(r.name);
      for (const r of await db
        .selectDistinct({ name: schema.meetingRole.name })
        .from(schema.meetingRole)
        .where(isNull(schema.meetingRole.personId)))
        add(r.name);
      for (const r of await db
        .selectDistinct({ name: schema.awardRecipient.personName })
        .from(schema.awardRecipient)
        .where(isNull(schema.awardRecipient.personId)))
        add(r.name);
      for (const r of await db
        .selectDistinct({ name: schema.awardRecipient.mentor })
        .from(schema.awardRecipient)
        .where(isNull(schema.awardRecipient.mentorPersonId)))
        add(r.name);
      for (const r of await db
        .selectDistinct({ first: schema.author.firstName, last: schema.author.lastName })
        .from(schema.author)
        .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
        .where(
          and(isNull(schema.author.personId), inArray(schema.abstract.status, LINKABLE_STATUSES)),
        ))
        add(`${r.first} ${r.last}`);
      return names.size;
    },

    /** The same for abstract authors, whose institution is the first affiliation printed for them. */
    async linkAuthors(actor: Actor): Promise<LinkReport> {
      if (!can(actor, "people")) throw new ForbiddenError();
      return matchEntries(db, await authorEntries(db), false, {
        coauthors: await loadCoauthors(db),
      });
    },

    /**
     * Points each award recipient at the abstract that won: the one abstract whose author has the recipient's name
     * in a meeting of the award's year. Two or none leaves the row unlinked.
     */
    async linkAwardsToAbstracts(actor: Actor): Promise<AwardLinkReport> {
      if (!can(actor, "people")) throw new ForbiddenError();
      const recipients = await db
        .select({
          id: schema.awardRecipient.id,
          name: schema.awardRecipient.personName,
          year: schema.awardRecipient.year,
          editionId: schema.awardRecipient.editionId,
        })
        .from(schema.awardRecipient)
        .where(
          and(
            inRealMeeting(schema.awardRecipient.editionId),
            isNull(schema.awardRecipient.abstractId),
          ),
        );
      const authors = await db
        .select({
          abstractId: schema.author.abstractId,
          firstName: schema.author.firstName,
          lastName: schema.author.lastName,
          year: schema.edition.year,
          editionId: schema.abstract.editionId,
        })
        .from(schema.author)
        .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
        .innerJoin(schema.edition, eq(schema.edition.id, schema.abstract.editionId))
        .where(and(realMeeting, eq(schema.abstract.status, "accepted")));
      // By the year of the meeting, and by the meeting itself for a recipient row that names its meeting.
      const byNameYear = new Map<string, Set<string>>();
      const add = (key: string, abstractId: string) =>
        byNameYear.set(key, (byNameYear.get(key) ?? new Set()).add(abstractId));
      for (const a of authors) {
        const name = normalizeName(`${a.firstName} ${a.lastName}`);
        add(`${a.year}|${name}`, a.abstractId);
        add(`${a.editionId}|${name}`, a.abstractId);
      }
      const statements: BatchItem<"sqlite">[] = [];
      let ambiguous = 0;
      let unmatched = 0;
      for (const r of recipients) {
        const name = normalizeName(r.name);
        // A school year ("2023-24") belongs to the meeting that ends it, so its second year is tried first.
        const first = /\d{4}/.exec(r.year)?.[0];
        const span = /^(\d{4})\s*-\s*(\d{2}|\d{4})$/.exec(r.year.trim());
        const second = span
          ? span[2].length === 2
            ? `${span[1].slice(0, 2)}${span[2]}`
            : span[2]
          : undefined;
        const found = r.editionId
          ? byNameYear.get(`${r.editionId}|${name}`)
          : ((second ? byNameYear.get(`${second}|${name}`) : undefined) ??
            (first ? byNameYear.get(`${first}|${name}`) : undefined));
        if (!found) unmatched += 1;
        else if (found.size > 1) ambiguous += 1;
        else {
          statements.push(
            db
              .update(schema.awardRecipient)
              .set({ abstractId: [...found][0] })
              .where(eq(schema.awardRecipient.id, r.id)),
          );
        }
      }
      for (let i = 0; i < statements.length; i += 60) {
        await runBatch(db, statements.slice(i, i + 60));
      }
      return { linked: statements.length, ambiguous, unmatched };
    },
  };
}
