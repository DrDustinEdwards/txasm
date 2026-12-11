import { and, eq, inArray } from "drizzle-orm";
import { inList, likeContains } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { DEFAULT_COUNTRY } from "../vocab";
import { institutionKey } from "./people-names";
import { currentNames } from "./people-institutions";
import {
  type Actor,
  type DB,
  ForbiddenError,
  ValidationError,
  clampSearchTerm,
  isChairAnywhere,
} from "./core";

// Institution dedup key: lowercased, trimmed, whitespace collapsed, and "%" and "_" removed, so "Texas A_M" and
// "Texas AM" are one institution. (The search escapes wildcards itself, with likeContains.) The seed and the ensure path
// use this same function so the unique index lines up.
export function normalizeInstitutionName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ").replace(/[%_]/g, "");
}

// Institution master list. Part of authoring, so any signed-in user may search it. The affiliation autocomplete
// searches it; ensure is the self-grow path when an author submits an abstract with a new institution: only someone
// with an abstract submitted (or a chair or admin) adds to it, so an account made to spam it has nothing to add with.
// Dedup is by normalized_name.
const INSTITUTION_NAME_MAX = 200;
const INSTITUTION_PLACE_MAX = 100;

export function createInstitutions(db: DB) {
  // The list grows from an abstract that has been submitted: a draft, or an account with none, adds nothing.
  async function requireSubmitted(actor: Actor) {
    if (isChairAnywhere(actor)) return;
    const submitted = await db.query.abstract.findFirst({
      columns: { id: true },
      where: and(
        eq(schema.abstract.submitterId, actor.userId),
        inArray(schema.abstract.status, [
          "submitted",
          "under_review",
          "revise",
          "accepted",
          "rejected",
        ]),
      ),
    });
    if (!submitted) throw new ForbiddenError();
  }

  return {
    /**
     * The schools whose current name has the typed text in it, and the schools one of whose other names does ("UTSA",
     * a former name): only current names are offered, so a new affiliation is never printed under a retired one.
     */
    async search(_actor: Actor, query: string) {
      // Cut to what D1's LIKE accepts (core.ts clampSearchTerm): a whole institution name is longer.
      const normalized = clampSearchTerm(normalizeInstitutionName(query));
      if (!normalized) return [];
      const columns = {
        id: schema.institution.id,
        name: schema.institution.name,
        city: schema.institution.city,
        region: schema.institution.region,
        country: schema.institution.country,
      };
      const aliases = await db
        .select({ alias: schema.institutionAlias.alias, name: schema.institutionAlias.name })
        .from(schema.institutionAlias);
      const other = new Set(aliases.map((a) => institutionKey(a.alias)));
      const current = currentNames(aliases);
      const viaAlias = [
        ...new Set(
          aliases
            .filter((a) => normalizeInstitutionName(a.alias).includes(normalized))
            .map((a) => normalizeInstitutionName(current.get(institutionKey(a.alias)) ?? a.name)),
        ),
      ];
      const [named, aliased] = await Promise.all([
        db
          .select(columns)
          .from(schema.institution)
          .where(likeContains(schema.institution.normalizedName, normalized))
          .orderBy(schema.institution.name)
          .limit(40),
        viaAlias.length
          ? db
              .select(columns)
              .from(schema.institution)
              .where(inList(schema.institution.normalizedName, viaAlias.slice(0, 40)))
          : Promise.resolve([]),
      ]);
      const seen = new Set<string>();
      return [...named, ...aliased]
        .filter(
          (row) => !other.has(institutionKey(row.name)) && !seen.has(row.id) && seen.add(row.id),
        )
        .sort((a, b) => a.name.localeCompare(b.name))
        .slice(0, 10);
    },

    // The state or province of each named institution that has one, by the name as given: an affiliation keeps no region
    // of its own, so the edit form reads it back from the master list that the typed one went into on submit.
    async regionsOf(names: string[]): Promise<Map<string, string>> {
      const byKey = new Map<string, string[]>();
      for (const n of names) {
        const key = normalizeInstitutionName(n);
        byKey.set(key, [...(byKey.get(key) ?? []), n]);
      }
      const out = new Map<string, string>();
      if (byKey.size === 0) return out;
      const rows = await db
        .select({ key: schema.institution.normalizedName, region: schema.institution.region })
        .from(schema.institution)
        .where(inList(schema.institution.normalizedName, [...byKey.keys()]));
      for (const row of rows) {
        if (!row.region) continue;
        for (const name of byKey.get(row.key) ?? []) out.set(name, row.region);
      }
      return out;
    },

    async ensure(
      actor: Actor,
      input: { name: string; city?: string; region?: string; country?: string },
    ) {
      let name = input.name.trim();
      if (!name) throw new ValidationError("Institution name is required.");
      if (name.length > INSTITUTION_NAME_MAX) {
        throw new ValidationError(
          `An institution name is at most ${INSTITUTION_NAME_MAX} characters.`,
        );
      }
      for (const value of [input.city, input.region, input.country]) {
        if ((value?.trim().length ?? 0) > INSTITUTION_PLACE_MAX) {
          throw new ValidationError(
            `A city, region or country is at most ${INSTITUTION_PLACE_MAX} characters.`,
          );
        }
      }
      await requireSubmitted(actor);
      // A former name or another spelling of a listed school is not a new school: the list keeps current names only.
      const key = institutionKey(name);
      const aliases = await db
        .select({ alias: schema.institutionAlias.alias, name: schema.institutionAlias.name })
        .from(schema.institutionAlias);
      const currentName = currentNames(aliases).get(key);
      if (currentName) {
        const row = await db.query.institution.findFirst({
          where: eq(schema.institution.normalizedName, normalizeInstitutionName(currentName)),
        });
        if (row) return row;
        // The current school is not listed yet: it is added under its current name, never the former one.
        name = currentName;
      }

      const normalized = normalizeInstitutionName(name);
      const existing = await db.query.institution.findFirst({
        where: eq(schema.institution.normalizedName, normalized),
      });
      if (existing) return existing;

      await db
        .insert(schema.institution)
        .values({
          name,
          city: input.city?.trim() || null,
          region: input.region?.trim() || null,
          country: input.country?.trim() || DEFAULT_COUNTRY,
          normalizedName: normalized,
        })
        .onConflictDoNothing();

      const row = await db.query.institution.findFirst({
        where: eq(schema.institution.normalizedName, normalized),
      });
      if (!row) throw new ValidationError("Could not save the institution.");
      return row;
    },
  };
}
