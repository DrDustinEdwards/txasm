import { likeContains } from "@dustinedwards/site-runtime/d1";
import { and, asc, count, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import {
  firstOrNotFound,
  type Actor,
  clampSearchTerm,
  type DB,
  ForbiddenError,
  can,
  runBatch,
  ValidationError,
} from "./core";
import { createPersonSchools, otherSchoolsOf } from "./people-schools";
import { normalizeName, splitPersonName } from "./people-names";
import { MERGE_HOPS } from "./people-find";
import { createPeopleMatching, type LinkReport } from "./people-match";
import { createPeopleAccount } from "./people-account";
import { createPersonAddresses } from "./people-addresses";
import { createUndeliverable } from "./undeliverable";
import { createPeopleImport } from "./people-import";
import { lastActive, meetingsAttended } from "./people-activity";
import { membershipOf } from "./membership";
import { meetingRolesOf } from "./service";

// People: one record per human, apart from any login. A printed name on an officer row, an award recipient, a mentor
// or an abstract author stays as printed and gains a pointer to its person; this module edits, merges and splits
// people, and ./people-match links the printed names.

function liveMatching(db: DB, query: string) {
  const term = clampSearchTerm(query).trim();
  return and(
    isNull(schema.person.mergedIntoId),
    term
      ? or(
          likeContains(schema.person.displayName, term),
          likeContains(schema.person.institution, term),
          inArray(
            schema.person.id,
            db
              .select({ id: schema.personName.personId })
              .from(schema.personName)
              .where(likeContains(schema.personName.name, term)),
          ),
        )
      : undefined,
  );
}

export function createPeople(db: DB) {
  async function resolve(id: string): Promise<string> {
    let current = id;
    for (let hops = 0; hops < MERGE_HOPS; hops += 1) {
      const row = await firstOrNotFound(
        db
          .select({ mergedIntoId: schema.person.mergedIntoId })
          .from(schema.person)
          .where(eq(schema.person.id, current)),
      );
      if (!row.mergedIntoId) return current;
      current = row.mergedIntoId;
    }
    throw new ValidationError("Merged people point in a circle.");
  }

  // A merged-away record is kept only so the merge can be undone; changes go to the person it was merged into.
  async function refuseIfMerged(id: string) {
    const [row] = await db
      .select({ mergedIntoId: schema.person.mergedIntoId })
      .from(schema.person)
      .where(eq(schema.person.id, id));
    if (row?.mergedIntoId) {
      throw new ValidationError("This record was merged into another person. Change that person.");
    }
  }

  const matching = createPeopleMatching(db);

  const account = createPeopleAccount(db);
  const imports = createPeopleImport(db);

  return {
    ...matching,
    ...account,
    ...imports,

    /**
     * The nightly run of the People page's buttons, in their order, so the records keep up without anyone pressing them:
     * match officers, award names and authors to people, point awards at the abstracts that won, file the addresses on
     * record and the imported ones. Each step is safe to run again, and a name the
     * matching cannot settle is left for the review page, as when a person presses the button.
     */
    async linkEverythingNow() {
      const job: Actor = { userId: "scheduled-job", grants: [{ role: "admin", editionId: null }] };
      // Counts only: a report's suggestions carry people's names, which stay out of the log.
      const counts = ({ suggestions: _names, ...rest }: LinkReport) => rest;
      const officers = counts(await matching.linkOfficersAndAwardees(job));
      const authors = counts(await matching.linkAuthors(job));
      const awards = await matching.linkAwardsToAbstracts(job);
      const emails = await account.collectEmails(job);
      const imported = await imports.attachImportedAddresses(job);
      return { officers, authors, awards, emails, imported };
    },
    ...createPersonAddresses(db),
    ...createPersonSchools(db, refuseIfMerged),

    // Live people (not merged away) whose name, institution or any spelling holds the search words.
    async list(actor: Actor, query = "", limit = 100, offset = 0) {
      if (!can(actor, "people")) throw new ForbiddenError();
      const people = await db
        .select()
        .from(schema.person)
        .where(liveMatching(db, query))
        .orderBy(asc(schema.person.familyName), asc(schema.person.displayName))
        .limit(Math.min(Math.max(limit, 1), 500))
        .offset(Math.max(offset, 0));
      const others = await otherSchoolsOf(
        db,
        people.map((p) => p.id),
      );
      return people.map((p) => ({ ...p, otherSchools: others.get(p.id) ?? [] }));
    },

    /**
     * One page of the People table: the search, one of three filters, one of four sorts, each worked out in SQL so a
     * long list is never read whole. `counts` is what each filter would show with the search kept.
     */
    async page(
      actor: Actor,
      options: {
        q: string;
        show: "all" | "no-email";
        sort: "name" | "institution" | "emails" | "added";
        dir: "asc" | "desc";
        limit: number;
        offset: number;
      },
    ) {
      if (!can(actor, "people")) throw new ForbiddenError();
      const emails = sql<number>`(select count(*) from person_email where person_email.person_id = ${schema.person.id})`;
      const filters = {
        all: undefined,
        "no-email": sql`${emails} = 0`,
      };
      const base = liveMatching(db, options.q);
      const order = options.dir === "desc" ? desc : asc;
      const sorted = {
        name: [order(schema.person.familyName), order(schema.person.displayName)],
        institution: [order(schema.person.institution), asc(schema.person.displayName)],
        emails: [order(emails), asc(schema.person.displayName)],
        added: [order(schema.person.createdAt), asc(schema.person.displayName)],
      }[options.sort];
      const countOf = async (show: keyof typeof filters) => {
        const [row] = await db
          .select({ n: count() })
          .from(schema.person)
          .where(and(base, filters[show]));
        return row?.n ?? 0;
      };
      // The two counts and the page side by side rather than one trip after another.
      const [all, noEmail, rows] = await Promise.all([
        countOf("all"),
        countOf("no-email"),
        db
          .select({
            id: schema.person.id,
            displayName: schema.person.displayName,
            institution: schema.person.institution,
            createdAt: schema.person.createdAt,
            emails,
          })
          .from(schema.person)
          .where(and(base, filters[options.show]))
          .orderBy(...sorted)
          .limit(Math.min(Math.max(options.limit, 1), 500))
          .offset(Math.max(options.offset, 0)),
      ]);
      const counts = { all, "no-email": noEmail };
      const total = counts[options.show];
      const others = await otherSchoolsOf(
        db,
        rows.map((r) => r.id),
      );
      return {
        rows: rows.map((r) => ({ ...r, otherSchools: others.get(r.id) ?? [] })),
        total,
        counts,
      };
    },

    /** How many people `list` would find with no limit: the real total behind the page. */
    async count(actor: Actor, query = "") {
      if (!can(actor, "people")) throw new ForbiddenError();
      const [row] = await db
        .select({ n: count() })
        .from(schema.person)
        .where(liveMatching(db, query));
      return row?.n ?? 0;
    },

    async get(actor: Actor, id: string) {
      if (!can(actor, "people")) throw new ForbiddenError();
      const person = await firstOrNotFound(
        db.select().from(schema.person).where(eq(schema.person.id, id)),
      );
      const [
        names,
        emails,
        officers,
        awards,
        mentored,
        roles,
        membership,
        mergedFrom,
        winner,
        schools,
      ] = await Promise.all([
        db.select().from(schema.personName).where(eq(schema.personName.personId, id)),
        db.select().from(schema.personEmail).where(eq(schema.personEmail.personId, id)),
        db.select().from(schema.branchOfficer).where(eq(schema.branchOfficer.personId, id)),
        db.select().from(schema.awardRecipient).where(eq(schema.awardRecipient.personId, id)),
        db.select().from(schema.awardRecipient).where(eq(schema.awardRecipient.mentorPersonId, id)),
        meetingRolesOf(db, id),
        membershipOf(db, id),
        // Records merged into this one, with their own spellings: shown beside this person's, and still read by matching.
        db.select().from(schema.person).where(eq(schema.person.mergedIntoId, id)),
        person.mergedIntoId
          ? db
              .select({ id: schema.person.id, displayName: schema.person.displayName })
              .from(schema.person)
              .where(eq(schema.person.id, person.mergedIntoId))
          : Promise.resolve([]),
        db
          .select()
          .from(schema.personInstitution)
          .where(eq(schema.personInstitution.personId, id))
          .orderBy(asc(schema.personInstitution.institution)),
      ]);
      const mergedNames = mergedFrom.length
        ? await db
            .select()
            .from(schema.personName)
            .where(
              inArray(
                schema.personName.personId,
                mergedFrom.map((m) => m.id),
              ),
            )
        : [];
      const marked = await createUndeliverable(db).among(emails.map((e) => e.email));
      return {
        person,
        names,
        schools,
        // Each address with the mark that stopped mail to it, if any.
        emails: emails.map((e) => ({
          ...e,
          undeliverable: marked.get(e.email.trim().toLowerCase()) ?? null,
        })),
        lastActive: (await lastActive(db, id)).get(id) ?? null,
        meetings: await meetingsAttended(db, id),
        officers,
        awards,
        mentored,
        roles,
        membership,
        mergedInto: winner[0] ?? null,
        mergedFrom: mergedFrom.map((m) => ({
          id: m.id,
          displayName: m.displayName,
          names: mergedNames.filter((n) => n.personId === m.id),
        })),
      };
    },

    async update(
      actor: Actor,
      id: string,
      patch: {
        displayName?: string;
        institution?: string | null;
        orcid?: string | null;
      },
    ) {
      if (!can(actor, "people")) throw new ForbiddenError();
      await refuseIfMerged(id);
      const set: Partial<typeof schema.person.$inferInsert> = {};
      if (patch.displayName !== undefined) {
        const name = patch.displayName.trim();
        if (!name) throw new ValidationError("A person needs a name.");
        Object.assign(set, { displayName: name, ...splitPersonName(name) });
      }
      if (patch.institution !== undefined) set.institution = patch.institution?.trim() || null;
      if (patch.orcid !== undefined) {
        const orcid = patch.orcid?.trim() || null;
        if (orcid && !/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid)) {
          throw new ValidationError("An ORCID looks like 0000-0002-1825-0097.");
        }
        set.orcid = orcid;
      }
      const updated = await firstOrNotFound(
        db.update(schema.person).set(set).where(eq(schema.person.id, id)).returning(),
      );
      // The corrected spelling is one the person goes by now, so rows printed with it find this person, not a new one.
      const normalized = set.displayName ? normalizeName(set.displayName) : "";
      if (set.displayName && normalized) {
        await db
          .insert(schema.personName)
          .values({ personId: id, name: set.displayName, normalized })
          .onConflictDoNothing();
      }
      return updated;
    },

    /** Adds another spelling to a person, so later imports match it. */
    async addName(actor: Actor, id: string, name: string) {
      if (!can(actor, "people")) throw new ForbiddenError();
      await refuseIfMerged(id);
      const normalized = normalizeName(name);
      if (!normalized) throw new ValidationError("Enter a name.");
      await db
        .insert(schema.personName)
        .values({ personId: id, name: name.trim(), normalized })
        .onConflictDoNothing();
    },

    /**
     * Folds the loser into the winner: every printed row that pointed at the loser now points at the winner, and the
     * loser stays as a row marked merged, keeping its own spellings, so it can be split again. Matching reads a
     * merged person's spellings as the winner's.
     */
    async merge(actor: Actor, winnerId: string, loserId: string) {
      if (!can(actor, "people")) throw new ForbiddenError();
      if (winnerId === loserId) throw new ValidationError("Choose two different people.");
      const target = await resolve(winnerId);
      const loser = await firstOrNotFound(
        db.select().from(schema.person).where(eq(schema.person.id, loserId)),
      );
      if (loser.mergedIntoId) throw new ValidationError("That person is already merged.");
      if (target === loserId) throw new ValidationError("That would merge a person into itself.");
      const results = await db.batch([
        db
          .update(schema.branchOfficer)
          .set({ personId: target })
          .where(eq(schema.branchOfficer.personId, loserId)),
        db
          .update(schema.awardRecipient)
          .set({ personId: target })
          .where(eq(schema.awardRecipient.personId, loserId)),
        db
          .update(schema.awardRecipient)
          .set({ mentorPersonId: target })
          .where(eq(schema.awardRecipient.mentorPersonId, loserId)),
        db
          .update(schema.meetingRole)
          .set({ personId: target })
          .where(eq(schema.meetingRole.personId, loserId)),
        db
          .update(schema.membership)
          .set({ personId: target })
          .where(eq(schema.membership.personId, loserId)),
        db
          .update(schema.memberListEntry)
          .set({ personId: target })
          .where(eq(schema.memberListEntry.personId, loserId)),
        db
          .update(schema.author)
          .set({ personId: target })
          .where(eq(schema.author.personId, loserId)),
        db
          .update(schema.registration)
          .set({ personId: target })
          .where(eq(schema.registration.personId, loserId)),
        // The merge is recorded only if the loser is still unmerged, so two merges of one person that ran together
        // cannot both take effect. Every move above is keyed by the loser's id, so the later one finds nothing to move.
        db
          .update(schema.person)
          .set({ mergedIntoId: target })
          .where(and(eq(schema.person.id, loserId), isNull(schema.person.mergedIntoId)))
          .returning({ id: schema.person.id }),
      ] as const);
      if (results[8].length === 0) {
        throw new ValidationError("That person is already merged.");
      }
    },

    /**
     * Undoes a merge: the loser is a person again and takes back the printed rows whose names are its own. A row
     * whose printed name both people used stays with the winner for an admin to move.
     */
    async split(actor: Actor, loserId: string) {
      if (!can(actor, "people")) throw new ForbiddenError();
      const loser = await firstOrNotFound(
        db.select().from(schema.person).where(eq(schema.person.id, loserId)),
      );
      const winnerId = loser.mergedIntoId;
      if (!winnerId) throw new ValidationError("That person is not merged into anyone.");
      const [own, theirs] = await Promise.all([
        db.select().from(schema.personName).where(eq(schema.personName.personId, loserId)),
        db.select().from(schema.personName).where(eq(schema.personName.personId, winnerId)),
      ]);
      const winnerKeys = new Set(theirs.map((n) => n.normalized));
      // Only a spelling the winner never used is the loser's alone; a printed row both used stays put.
      const keys = own.map((n) => n.normalized).filter((k) => !winnerKeys.has(k));
      const keyOf = (name: string | null) => normalizeName(name ?? "");
      const [officers, awards] = await Promise.all([
        db.select().from(schema.branchOfficer).where(eq(schema.branchOfficer.personId, winnerId)),
        db
          .select()
          .from(schema.awardRecipient)
          .where(
            or(
              eq(schema.awardRecipient.personId, winnerId),
              eq(schema.awardRecipient.mentorPersonId, winnerId),
            ),
          ),
      ]);
      const statements: BatchItem<"sqlite">[] = [
        db.update(schema.person).set({ mergedIntoId: null }).where(eq(schema.person.id, loserId)),
      ];
      const claim = (name: string | null) => keys.includes(keyOf(name));
      for (const r of officers) {
        if (claim(r.name)) {
          statements.push(
            db
              .update(schema.branchOfficer)
              .set({ personId: loserId })
              .where(eq(schema.branchOfficer.id, r.id)),
          );
        }
      }
      for (const r of awards) {
        if (r.personId === winnerId && claim(r.personName)) {
          statements.push(
            db
              .update(schema.awardRecipient)
              .set({ personId: loserId })
              .where(eq(schema.awardRecipient.id, r.id)),
          );
        }
        if (r.mentorPersonId === winnerId && claim(r.mentor)) {
          statements.push(
            db
              .update(schema.awardRecipient)
              .set({ mentorPersonId: loserId })
              .where(eq(schema.awardRecipient.id, r.id)),
          );
        }
      }
      // Service, authorship, registrations and lines of the membership list come back the same way, by the name printed
      // on each row; a membership follows the registration that made it.
      const [roles, authors, registrations, listed] = await Promise.all([
        db.select().from(schema.meetingRole).where(eq(schema.meetingRole.personId, winnerId)),
        db.select().from(schema.author).where(eq(schema.author.personId, winnerId)),
        db.select().from(schema.registration).where(eq(schema.registration.personId, winnerId)),
        db
          .select()
          .from(schema.memberListEntry)
          .where(eq(schema.memberListEntry.personId, winnerId)),
      ]);
      const back = { personId: loserId };
      const ids = <T extends { id: string }>(rows: T[], name: (row: T) => string) =>
        rows.filter((row) => claim(name(row))).map((row) => row.id);
      const full = (row: { firstName: string; lastName: string }) =>
        `${row.firstName} ${row.lastName}`;
      const roleIds = ids(roles, (r) => r.name);
      const authorIds = ids(authors, full);
      const registrationIds = ids(registrations, full);
      const listedIds = ids(listed, (row) => `${row.givenName} ${row.familyName}`);
      // D1 takes 100 bound values a statement.
      const chunks = (list: string[]) =>
        Array.from({ length: Math.ceil(list.length / 80) }, (_, i) =>
          list.slice(i * 80, i * 80 + 80),
        );
      for (const part of chunks(roleIds)) {
        statements.push(
          db.update(schema.meetingRole).set(back).where(inArray(schema.meetingRole.id, part)),
        );
      }
      for (const part of chunks(authorIds)) {
        statements.push(db.update(schema.author).set(back).where(inArray(schema.author.id, part)));
      }
      for (const part of chunks(registrationIds)) {
        statements.push(
          db.update(schema.registration).set(back).where(inArray(schema.registration.id, part)),
          db
            .update(schema.membership)
            .set(back)
            .where(inArray(schema.membership.registrationId, part)),
        );
      }
      for (const part of chunks(listedIds)) {
        statements.push(
          db
            .update(schema.memberListEntry)
            .set(back)
            .where(inArray(schema.memberListEntry.id, part)),
        );
      }
      await runBatch(db, statements);
    },
  };
}
