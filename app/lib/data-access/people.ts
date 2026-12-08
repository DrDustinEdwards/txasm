import { likeContains } from "@dustinedwards/site-runtime/d1";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import {
  type Actor,
  clampSearchTerm,
  type DB,
  ForbiddenError,
  isAdmin,
  NotFoundError,
  runBatch,
  ValidationError,
} from "./core";
import {
  compatible,
  distance,
  institutionKey,
  normalizeName,
  splitPersonName,
} from "./people-names";

// People: one record per human, apart from any login. The printed name on an officer row, an award recipient or a
// mentor stays as printed; this module links each to a person beside it and never rewrites the printed text. Matching is
// cautious (the design doc, "Matching old names to people"): the same full name with a compatible institution links
// by itself; anything else is reported as a suggestion for an admin and writes nothing.

type Source = "officer" | "award" | "mentor";

interface Entry {
  source: Source;
  id: string;
  name: string;
  key: string;
  institution: string; // institutionKey, for comparing
  printedInstitution: string; // as printed, for the person's current institution
}

export interface NameSuggestion {
  /** Why these are offered together. */
  reason: "different institutions" | "middle name or initial" | "near spelling";
  names: string[];
  institutions: string[];
}

export interface LinkReport {
  created: number;
  linked: number;
  /** Rows left unlinked because their group needs a person's eye. */
  suggestions: NameSuggestion[];
}

async function loadEntries(db: DB): Promise<Entry[]> {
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
    .from(schema.awardRecipient);
  const out: Entry[] = [];
  const push = (source: Source, id: string, name: string | null, institution: string | null) => {
    const trimmed = (name ?? "").trim();
    const key = normalizeName(trimmed);
    if (key) {
      out.push({
        source,
        id,
        name: trimmed,
        key,
        institution: institutionKey(institution),
        printedInstitution: (institution ?? "").trim(),
      });
    }
  };
  for (const r of officers) push("officer", r.id, r.name, r.institution);
  for (const r of awards) {
    if (!r.personId) push("award", r.id, r.name, r.institution);
    if (!r.mentorPersonId) push("mentor", r.id, r.mentor, null);
  }
  return out;
}

const mostCommon = (values: string[]) => {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return (
    [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? ""
  );
};

function suggestionsFor(groups: Map<string, Entry[]>, blocked: Set<string>): NameSuggestion[] {
  const out: NameSuggestion[] = [];
  for (const key of blocked) {
    const rows = groups.get(key)!;
    out.push({
      reason: "different institutions",
      names: [mostCommon(rows.map((r) => r.name))],
      institutions: [...new Set(rows.map((r) => r.institution).filter(Boolean))],
    });
  }
  const keys = [...groups.keys()].sort();
  const parts = new Map(keys.map((k) => [k, k.split(" ")]));
  for (let i = 0; i < keys.length; i += 1) {
    for (let j = i + 1; j < keys.length; j += 1) {
      const [a, b] = [keys[i], keys[j]];
      const pa = parts.get(a)!;
      const pb = parts.get(b)!;
      let reason: NameSuggestion["reason"] | null = null;
      if (
        pa.length > 1 &&
        pb.length > 1 &&
        pa[0] === pb[0] &&
        pa[pa.length - 1] === pb[pb.length - 1] &&
        (pa.length !== pb.length || pa.slice(1, -1).join(" ")[0] === pb.slice(1, -1).join(" ")[0])
      ) {
        reason = "middle name or initial";
      } else if (a.length >= 8 && distance(a, b) === 1) {
        reason = "near spelling";
      }
      if (!reason) continue;
      const rows = [...groups.get(a)!, ...groups.get(b)!];
      out.push({
        reason,
        names: [
          mostCommon(groups.get(a)!.map((r) => r.name)),
          mostCommon(groups.get(b)!.map((r) => r.name)),
        ],
        institutions: [...new Set(rows.map((r) => r.institution).filter(Boolean))],
      });
    }
  }
  return out;
}

export function createPeople(db: DB) {
  async function resolve(id: string): Promise<string> {
    let current = id;
    for (let hops = 0; hops < 20; hops += 1) {
      const [row] = await db
        .select({ mergedIntoId: schema.person.mergedIntoId })
        .from(schema.person)
        .where(eq(schema.person.id, current));
      if (!row) throw new NotFoundError();
      if (!row.mergedIntoId) return current;
      current = row.mergedIntoId;
    }
    throw new ValidationError("Merged people point in a circle.");
  }

  return {
    /** Matches unlinked officer rows, award recipients and mentors to people, creating a person where none exists. */
    async linkOfficersAndAwardees(actor: Actor): Promise<LinkReport> {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const entries = await loadEntries(db);
      const groups = new Map<string, Entry[]>();
      for (const e of entries) groups.set(e.key, [...(groups.get(e.key) ?? []), e]);

      // A merged person's spellings belong to whoever it was merged into.
      const people = await db
        .select({ id: schema.person.id, mergedIntoId: schema.person.mergedIntoId })
        .from(schema.person);
      const parent = new Map(people.map((p) => [p.id, p.mergedIntoId]));
      const top = (id: string) => {
        let current = id;
        for (let hops = 0; hops < 20 && parent.get(current); hops += 1)
          current = parent.get(current)!;
        return current;
      };
      const existing = await db
        .select({ personId: schema.personName.personId, normalized: schema.personName.normalized })
        .from(schema.personName);
      const byKey = new Map<string, Set<string>>();
      for (const r of existing) {
        byKey.set(r.normalized, (byKey.get(r.normalized) ?? new Set()).add(top(r.personId)));
      }

      const blocked = new Set<string>();
      const statements: BatchItem<"sqlite">[] = [];
      let created = 0;
      let linked = 0;
      const link = (e: Entry, personId: string) => {
        linked += 1;
        if (e.source === "officer") {
          statements.push(
            db
              .update(schema.branchOfficer)
              .set({ personId })
              .where(eq(schema.branchOfficer.id, e.id)),
          );
        } else if (e.source === "award") {
          statements.push(
            db
              .update(schema.awardRecipient)
              .set({ personId })
              .where(eq(schema.awardRecipient.id, e.id)),
          );
        } else {
          statements.push(
            db
              .update(schema.awardRecipient)
              .set({ mentorPersonId: personId })
              .where(eq(schema.awardRecipient.id, e.id)),
          );
        }
      };

      for (const [key, rows] of groups) {
        const institutions = [...new Set(rows.map((r) => r.institution).filter(Boolean))];
        const known = byKey.get(key);
        const agree = institutions.every((a) => institutions.every((b) => compatible(a, b)));
        if (!agree || (known && known.size > 1)) {
          blocked.add(key);
          continue;
        }
        let personId: string;
        if (known && known.size === 1) {
          personId = [...known][0];
        } else {
          personId = crypto.randomUUID();
          const display = mostCommon(rows.map((r) => r.name));
          const institution = mostCommon(rows.map((r) => r.printedInstitution).filter(Boolean));
          statements.push(
            db.insert(schema.person).values({
              id: personId,
              displayName: display,
              ...splitPersonName(display),
              institution: institution || null,
            }),
          );
          for (const spelling of new Set(rows.map((r) => r.name))) {
            statements.push(
              db
                .insert(schema.personName)
                .values({ personId, name: spelling, normalized: key })
                .onConflictDoNothing(),
            );
          }
          created += 1;
        }
        for (const e of rows) link(e, personId);
      }

      for (let i = 0; i < statements.length; i += 60)
        await runBatch(db, statements.slice(i, i + 60));
      return { created, linked, suggestions: suggestionsFor(groups, blocked) };
    },

    async list(actor: Actor, query = "", limit = 100) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const term = clampSearchTerm(query).trim();
      const rows = await db
        .select()
        .from(schema.person)
        .where(
          and(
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
          ),
        )
        .orderBy(asc(schema.person.familyName), asc(schema.person.displayName))
        .limit(Math.min(Math.max(limit, 1), 500));
      return rows;
    },

    async get(actor: Actor, id: string) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const [person] = await db.select().from(schema.person).where(eq(schema.person.id, id));
      if (!person) throw new NotFoundError();
      const [names, emails, officers, awards, mentored] = await Promise.all([
        db.select().from(schema.personName).where(eq(schema.personName.personId, id)),
        db.select().from(schema.personEmail).where(eq(schema.personEmail.personId, id)),
        db.select().from(schema.branchOfficer).where(eq(schema.branchOfficer.personId, id)),
        db.select().from(schema.awardRecipient).where(eq(schema.awardRecipient.personId, id)),
        db.select().from(schema.awardRecipient).where(eq(schema.awardRecipient.mentorPersonId, id)),
      ]);
      return { person, names, emails, officers, awards, mentored };
    },

    async update(
      actor: Actor,
      id: string,
      patch: {
        displayName?: string;
        institution?: string | null;
        orcid?: string | null;
        hidden?: boolean;
      },
    ) {
      if (!isAdmin(actor)) throw new ForbiddenError();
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
      if (patch.hidden !== undefined) set.hidden = patch.hidden;
      const [updated] = await db
        .update(schema.person)
        .set(set)
        .where(eq(schema.person.id, id))
        .returning();
      if (!updated) throw new NotFoundError();
      return updated;
    },

    /** Adds another spelling to a person, so later imports match it. */
    async addName(actor: Actor, id: string, name: string) {
      if (!isAdmin(actor)) throw new ForbiddenError();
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
      if (!isAdmin(actor)) throw new ForbiddenError();
      if (winnerId === loserId) throw new ValidationError("Choose two different people.");
      const target = await resolve(winnerId);
      const [loser] = await db.select().from(schema.person).where(eq(schema.person.id, loserId));
      if (!loser) throw new NotFoundError();
      if (loser.mergedIntoId) throw new ValidationError("That person is already merged.");
      if (target === loserId) throw new ValidationError("That would merge a person into itself.");
      await runBatch(db, [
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
        db.update(schema.person).set({ mergedIntoId: target }).where(eq(schema.person.id, loserId)),
      ]);
    },

    /**
     * Undoes a merge: the loser is a person again and takes back the printed rows whose names are its own. A row
     * whose printed name both people used stays with the winner for an admin to move.
     */
    async split(actor: Actor, loserId: string) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const [loser] = await db.select().from(schema.person).where(eq(schema.person.id, loserId));
      if (!loser) throw new NotFoundError();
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
        db.select().from(schema.awardRecipient),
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
      await runBatch(db, statements);
    },
  };
}
