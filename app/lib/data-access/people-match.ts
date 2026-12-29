import { and, eq, inArray, isNull } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import { onFile, topIn } from "./people-find";
import { schoolReader } from "./people-institutions";
import { type Actor, type DB, ForbiddenError, can } from "./core";
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { type Coauthors, LINKABLE_STATUSES, loadCoauthors } from "./people-coauthors";
import {
  type Entry,
  type Source,
  authorEntries,
  memberEntries,
  officerEntries,
} from "./people-entries";
import { compatible, initialOnly, normalizeName, splitPersonName } from "./people-names";
import { mostCommon, type NameSuggestion, suggestionsFor } from "./people-suggestions";
import { inRealMeeting, realMeeting } from "./real-only";

// Matching printed names to people. Cautious by design (the design doc, "Matching old names to people"): the same full
// name with a compatible institution links by itself; a name at institutions that do not fit, a middle name or initial,
// or a near spelling is reported for an admin and writes nothing. Printed text is never changed, only a pointer set.

export interface LinkReport {
  created: number;
  linked: number;
  /** Of those linked, the rows that joined a person already on file (the rest went to people this run made). */
  joined: number;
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

type MatchContext = Awaited<ReturnType<typeof loadMatchContext>>;

/**
 * What matching reads about the people on file: each person's institution as the school list reads it, and who goes by
 * each spelling. A merged person's spellings belong to whoever it was merged into.
 */
async function loadMatchContext(db: DB) {
  const [people, read, emails, existing, schools] = await Promise.all([
    db
      .select({
        id: schema.person.id,
        mergedIntoId: schema.person.mergedIntoId,
        institution: schema.person.institution,
      })
      .from(schema.person),
    // Each printed line is read down to the institution it names, by its full name where the admin's list has one.
    schoolReader(db),
    // A person's addresses say where they are when their printed institution names no school on the list.
    // One somebody only typed on their record is not evidence of their school.
    db
      .select({ personId: schema.personEmail.personId, email: schema.personEmail.email })
      .from(schema.personEmail)
      .where(onFile),
    db
      .select({ personId: schema.personName.personId, normalized: schema.personName.normalized })
      .from(schema.personName),
    // Schools a person used to be at or holds as well: a name printed at any of them can be the same person.
    db
      .select({
        personId: schema.personInstitution.personId,
        institution: schema.personInstitution.institution,
      })
      .from(schema.personInstitution),
  ]);
  const parent = new Map(people.map((p) => [p.id, p.mergedIntoId]));
  const emailsOf = new Map<string, string[]>();
  for (const e of emails) emailsOf.set(e.personId, [...(emailsOf.get(e.personId) ?? []), e.email]);
  const institutionOf = new Map(
    people.map((p) => [p.id, read(p.institution, emailsOf.get(p.id) ?? []).key]),
  );
  // Every school a person is known at, the current one first. A merged person's schools belong to whoever it was merged into.
  const institutionsOf = new Map<string, string[]>();
  const addSchool = (personId: string, key: string | undefined) => {
    const top = topIn(parent, personId);
    if (key) institutionsOf.set(top, [...new Set([...(institutionsOf.get(top) ?? []), key])]);
  };
  for (const p of people) if (!p.mergedIntoId) addSchool(p.id, institutionOf.get(p.id));
  for (const p of people) if (p.mergedIntoId) addSchool(p.id, institutionOf.get(p.id));
  for (const school of schools) addSchool(school.personId, read(school.institution, []).key);
  const byKey = new Map<string, Set<string>>();
  for (const r of existing) {
    byKey.set(r.normalized, (byKey.get(r.normalized) ?? new Set()).add(topIn(parent, r.personId)));
  }
  return { read, institutionsOf, byKey };
}

// `dryRun` reads the same matches and writes nothing, so the names that still need a person's eye can be listed at any
// time, not only in the answer to the run that found them; `keep` is how many suggestions the report carries.
async function matchEntries(
  db: DB,
  all: Entry[],
  pairs: boolean,
  {
    dryRun = false,
    keep = 200,
    coauthors = null as Coauthors | null,
    // A name no person has, printed once, makes a new person even with no institution: there is nobody to mistake it for.
    // The membership list asks this, so everyone on it is on file; the printed records keep the stricter rule.
    lone = false,
    // What every pass reads about the people on file, loaded once when several passes run without writing.
    context = null as MatchContext | null,
  } = {},
): Promise<LinkReport> {
  // A field naming several people is not one person: it is left unlinked and listed for review.
  const several = all.filter((e) => e.several);
  const single = all.filter((e) => !e.several);
  const entries = single.filter((e) => !initialOnly(e.key));
  const skipped = single.length - entries.length;
  const groups = new Map<string, Entry[]>();
  for (const e of entries) groups.set(e.key, [...(groups.get(e.key) ?? []), e]);

  const { read, institutionsOf, byKey } = context ?? (await loadMatchContext(db));
  for (const e of all)
    ({ printed: e.printedInstitution, key: e.institution } = read(
      e.printedInstitution,
      e.email ? [e.email] : [],
    ));

  const blocked = new Set<string>();
  const statements: BatchItem<"sqlite">[] = [];
  const toLink = new Map<string, { source: Source; personId: string; ids: string[] }>();
  const made = new Set<string>();
  let created = 0;
  let linked = 0;
  let joined = 0;

  for (const [key, rows] of groups) {
    const institutions = [...new Set(rows.map((r) => r.institution).filter(Boolean))];
    // A row with no institution printed proves nothing about which person it is: it is never compatible with a name
    // at some institution, only reported for an admin.
    const known = byKey.get(key);
    if (rows.some((r) => !r.institution) && !(lone && !known && rows.length === 1)) {
      blocked.add(key);
      continue;
    }
    if (known && known.size > 1) {
      blocked.add(key);
      continue;
    }
    const personId = known ? [...known][0] : null;
    // A person with no institution on record (one made from a registration, say) proves nothing either: a same-named
    // row at some institution is not taken for them, only reported.
    if (personId && !institutionsOf.get(personId)?.length) {
      blocked.add(key);
      continue;
    }
    // The institutions printed for these rows must fit each other and, when a person already exists, that person.
    const against = personId ? institutionsOf.get(personId)! : [];
    // Each school printed fits the others, and some school the person is known at (a former or joint one counts).
    const fits =
      institutions.every((a) => institutions.every((b) => compatible(a, b))) &&
      (against.length === 0 || institutions.every((a) => against.some((b) => compatible(a, b))));
    // Institutions that do not fit are still one person when shared co-authors tie them together (someone who moved).
    if (!fits && !coauthors?.joins(key, (line) => read(line).key, against[0])) {
      blocked.add(key);
      continue;
    }
    let target: string;
    if (personId) {
      target = personId;
      joined += rows.length;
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
      made.add(target);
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

  // One update per person and kind of row, in chunks that stay under D1's bound-parameter limit. Each row is linked only
  // while it is still unlinked, so a link an admin made while this ran is not written over.
  for (const { source, personId, ids } of toLink.values()) {
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      if (source === "officer") {
        statements.push(
          db
            .update(schema.branchOfficer)
            .set({ personId })
            .where(
              and(inArray(schema.branchOfficer.id, chunk), isNull(schema.branchOfficer.personId)),
            ),
        );
      } else if (source === "award") {
        statements.push(
          db
            .update(schema.awardRecipient)
            .set({ personId })
            .where(
              and(inArray(schema.awardRecipient.id, chunk), isNull(schema.awardRecipient.personId)),
            ),
        );
      } else if (source === "mentor") {
        statements.push(
          db
            .update(schema.awardRecipient)
            .set({ mentorPersonId: personId })
            .where(
              and(
                inArray(schema.awardRecipient.id, chunk),
                isNull(schema.awardRecipient.mentorPersonId),
              ),
            ),
        );
      } else if (source === "member") {
        statements.push(
          db
            .update(schema.memberListEntry)
            .set({ personId, personCreated: made.has(personId) })
            .where(
              and(
                inArray(schema.memberListEntry.id, chunk),
                isNull(schema.memberListEntry.personId),
              ),
            ),
        );
      } else if (source === "served") {
        statements.push(
          db
            .update(schema.meetingRole)
            .set({ personId })
            .where(and(inArray(schema.meetingRole.id, chunk), isNull(schema.meetingRole.personId))),
        );
      } else {
        statements.push(
          db
            .update(schema.author)
            .set({ personId })
            .where(and(inArray(schema.author.id, chunk), isNull(schema.author.personId))),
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
    joined,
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
     * Matches the membership list's lines that no address settled to people by name and school, the same rule as the
     * printed records, creating a person for a name nobody has. A name at a school that does not fit is left for the
     * review page. With dryRun it only counts.
     */
    async linkMemberList(actor: Actor, dryRun = false): Promise<LinkReport> {
      if (!can(actor, "people")) throw new ForbiddenError();
      return matchEntries(db, await memberEntries(db), false, { dryRun, lone: true });
    },

    /**
     * The names the matching left for a person to decide, read again without changing anything: the officer, award and
     * mentor names, the author names, then the membership list's. The page behind the "to review" counts.
     */
    async listToReview(actor: Actor) {
      if (!can(actor, "people")) throw new ForbiddenError();
      // Nothing is written, so the three passes share one read of the people on file, and every read runs at once.
      const [context, officers, authors, members, coauthors] = await Promise.all([
        loadMatchContext(db),
        officerEntries(db),
        authorEntries(db),
        memberEntries(db),
        loadCoauthors(db),
      ]);
      const options = { dryRun: true, keep: Number.MAX_SAFE_INTEGER, context };
      return {
        officers: await matchEntries(db, officers, true, options),
        authors: await matchEntries(db, authors, false, { ...options, coauthors }),
        members: await matchEntries(db, members, false, { ...options, lone: true }),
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
      // One wave: the five lists are read together.
      const [officers, roles, recipients, mentors, authors] = await Promise.all([
        db
          .selectDistinct({ name: schema.branchOfficer.name })
          .from(schema.branchOfficer)
          .where(isNull(schema.branchOfficer.personId)),
        db
          .selectDistinct({ name: schema.meetingRole.name })
          .from(schema.meetingRole)
          .where(
            and(inRealMeeting(schema.meetingRole.editionId), isNull(schema.meetingRole.personId)),
          ),
        db
          .selectDistinct({ name: schema.awardRecipient.personName })
          .from(schema.awardRecipient)
          .where(
            and(
              inRealMeeting(schema.awardRecipient.editionId),
              isNull(schema.awardRecipient.personId),
            ),
          ),
        db
          .selectDistinct({ name: schema.awardRecipient.mentor })
          .from(schema.awardRecipient)
          .where(
            and(
              inRealMeeting(schema.awardRecipient.editionId),
              isNull(schema.awardRecipient.mentorPersonId),
            ),
          ),
        db
          .selectDistinct({ first: schema.author.firstName, last: schema.author.lastName })
          .from(schema.author)
          .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
          .where(
            and(
              inRealMeeting(schema.abstract.editionId),
              isNull(schema.author.personId),
              inArray(schema.abstract.status, LINKABLE_STATUSES),
            ),
          ),
      ]);
      for (const r of [...officers, ...roles, ...recipients, ...mentors]) add(r.name);
      for (const r of authors) add(`${r.first} ${r.last}`);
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
