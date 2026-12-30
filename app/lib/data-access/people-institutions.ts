// Which institution a printed affiliation line names, for matching printed names to people, and the admin's list of
// other ways an institution is written (an abbreviation, an older name, another spelling).
import { asc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { type Actor, type DB, ForbiddenError, can, ValidationError } from "./core";
import { institutionKey, namedInstitution } from "./people-names";
import { normalizeInstitutionName } from "./institutions";

const MAX_LENGTH = 160;

export interface InstitutionAlias {
  alias: string;
  name: string;
  /** The last year a former name was the school's name; null or absent for another spelling. */
  formerUntil?: number | null;
}

/** A school on the list, by its current name. */
export interface School {
  name: string;
}

/** An email domain and the school it belongs to. */
export interface SchoolDomain {
  domain: string;
  name: string;
}

/**
 * The name each other way of writing a school stands for, followed to the end: a spelling listed beside a name that
 * has since become a former name ("UT Health San Antonio" beside "University of Texas Health Science Center at San
 * Antonio") reads as the current school.
 */
export function currentNames(aliases: ReadonlyArray<InstitutionAlias>): Map<string, string> {
  const next = new Map(aliases.map((a) => [institutionKey(a.alias), a.name]));
  const out = new Map<string, string>();
  for (const [key, first] of next) {
    let name = first;
    // One step for anything an admin adds, one more for each later rename. A name met twice ends it.
    const seen = new Set([key]);
    for (let at = institutionKey(name); next.has(at) && !seen.has(at); at = institutionKey(name)) {
      seen.add(at);
      name = next.get(at)!;
    }
    out.set(key, name);
  }
  return out;
}

/**
 * Reads printed affiliation lines down to their school, by the school list (`schools`) and the other ways a school is
 * written (`aliases`): "UTSA" and "University of Texas at San Antonio" are one place, printed by its current name.
 *
 * A line is read in this order. The part that names the institution ("Department of Biology, Rice University, Houston"
 * is "Rice University"), kept with the part after a comma only when the two together are a school on the list
 * ("University of Texas, Austin"), never a city ("University of North Texas, Denton"). When that part is not on the
 * list, a school the list holds printed anywhere in the line ("South Texas Center for Emerging Infectious Diseases,
 * The University of Texas at San Antonio"), the longest when several are. When the line names no school on the list,
 * the school of one of the person's email addresses ("someone@utmb.edu" is at UTMB). Otherwise the line as read.
 */
export function institutionReader(
  aliases: ReadonlyArray<InstitutionAlias>,
  schools: ReadonlyArray<School> = [],
  domains: ReadonlyArray<SchoolDomain> = [],
) {
  const full = currentNames(aliases);
  const current = (name: string) => full.get(institutionKey(name)) ?? name;
  const known = new Map<string, string>();
  for (const s of schools) known.set(institutionKey(s.name), current(s.name));
  for (const [key, name] of full) {
    known.set(key, name);
    known.set(institutionKey(name), name);
  }
  known.delete("");
  const byDomain = new Map(domains.map((d) => [d.domain.trim().toLowerCase(), current(d.name)]));
  const isAlias = (key: string) => full.has(key);
  const isKnown = (key: string) => known.has(key);
  const spelled = current;
  // Longest first, so "University of Houston-Clear Lake" is found before "University of Houston".
  const keys = [...known.keys()].sort((a, b) => b.length - a.length);
  const within = (line: string) => {
    const padded = ` ${institutionKey(line)} `;
    const key = keys.find((k) => padded.includes(` ${k} `));
    return key ? known.get(key)! : null;
  };
  const ofEmail = (email: string) => {
    let domain = email.trim().toLowerCase().split("@")[1] ?? "";
    // An address at a school's subdomain ("ag.tamu.edu") is at the school, unless the list names the subdomain itself.
    while (domain.includes(".")) {
      const school = byDomain.get(domain);
      if (school) return school;
      domain = domain.slice(domain.indexOf(".") + 1);
    }
    return null;
  };
  const as = (text: string) => ({ printed: text, key: institutionKey(text) });
  return (printed: string | null | undefined, emails: ReadonlyArray<string> = []) => {
    const text = spelled(namedInstitution(printed, isKnown, isAlias));
    if (isKnown(institutionKey(text))) return as(text);
    const found = printed ? within(printed) : null;
    if (found) return as(found);
    for (const email of emails) {
      const school = ofEmail(email);
      if (school) return as(school);
    }
    return as(text);
  };
}

/** The reader for the school list and its other names as they stand in the database. */
export async function schoolReader(db: DB) {
  const [aliases, schools, domains] = await Promise.all([
    createInstitutionAliases(db).all(),
    db.select({ name: schema.institution.name }).from(schema.institution),
    db
      .select({ domain: schema.institutionDomain.domain, name: schema.institutionDomain.name })
      .from(schema.institutionDomain),
  ]);
  return institutionReader(aliases, schools, domains);
}

function validate(input: InstitutionAlias) {
  const alias = input.alias.trim().replace(/\s+/g, " ");
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!alias || !name) throw new ValidationError("Give both the other spelling and the school.");
  if (alias.length > MAX_LENGTH || name.length > MAX_LENGTH) {
    throw new ValidationError("Keep both names short.");
  }
  if (institutionKey(alias) === institutionKey(name)) {
    throw new ValidationError("Those two already read as the same name.");
  }
  const until = input.formerUntil ?? null;
  if (
    until !== null &&
    (!Number.isInteger(until) || until < 1800 || until > new Date().getFullYear())
  ) {
    throw new ValidationError("Give the last year the old name was used, such as 2020.");
  }
  return { alias, name, formerUntil: until };
}

export function createInstitutionAliases(db: DB) {
  const all = () =>
    db
      .select({
        id: schema.institutionAlias.id,
        alias: schema.institutionAlias.alias,
        name: schema.institutionAlias.name,
        formerUntil: schema.institutionAlias.formerUntil,
      })
      .from(schema.institutionAlias)
      .orderBy(asc(schema.institutionAlias.name), asc(schema.institutionAlias.alias));
  return {
    /** For the matching itself: no actor, like the nightly run that calls it. */
    all,

    async list(actor: Actor) {
      if (!can(actor, "people")) throw new ForbiddenError();
      return all();
    },

    async create(actor: Actor, input: InstitutionAlias) {
      if (!can(actor, "people")) throw new ForbiddenError();
      const values = validate(input);
      const key = institutionKey(values.alias);
      const existing = await all();
      if (existing.some((a) => institutionKey(a.alias) === key)) {
        throw new ValidationError("That spelling is already listed.");
      }
      // A spelling cannot stand for a name that is itself listed as another spelling: the list is one step deep.
      if (existing.some((a) => institutionKey(a.alias) === institutionKey(values.name))) {
        throw new ValidationError(
          "That school is itself listed as another spelling. Use its full name.",
        );
      }
      // The school beside it is on the school list by that name, so the autocomplete offers it.
      await db
        .insert(schema.institution)
        .values({ name: values.name, normalizedName: normalizeInstitutionName(values.name) })
        .onConflictDoNothing();
      const [created] = await db.insert(schema.institutionAlias).values(values).returning();
      return created;
    },

    async remove(actor: Actor, id: string) {
      if (!can(actor, "people")) throw new ForbiddenError();
      await db.delete(schema.institutionAlias).where(eq(schema.institutionAlias.id, id));
      return { id };
    },
  };
}
