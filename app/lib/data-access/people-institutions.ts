// Which institution a printed affiliation line names, for matching printed names to people, and the admin's list of
// other ways an institution is written (an abbreviation, an older name, another spelling).
import { asc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { type Actor, type DB, ForbiddenError, can, ValidationError } from "./core";
import { institutionKey, namedInstitution } from "./people-names";

export interface InstitutionAlias {
  alias: string;
  name: string;
}

const MAX_LENGTH = 160;

/**
 * Reads printed affiliation lines down to their institution. `lines` is every line being compared, which is what tells
 * a campus from a city ("University of Texas, Austin"); `aliases` makes "UTSA" and "University of Texas at San
 * Antonio" one place, printed by its full name.
 */
export function institutionReader(
  lines: ReadonlyArray<string | null | undefined>,
  aliases: ReadonlyArray<InstitutionAlias>,
) {
  const full = new Map(aliases.map((a) => [institutionKey(a.alias), a.name]));
  const isAlias = (key: string) => full.has(key);
  const spelled = (text: string) => full.get(institutionKey(text)) ?? text;
  const named = new Set(
    lines.map((line) => institutionKey(spelled(namedInstitution(line, undefined, isAlias)))),
  );
  const isNamed = (key: string) => named.has(key);
  return (printed: string | null | undefined) => {
    const text = spelled(namedInstitution(printed, isNamed, isAlias));
    return { printed: text, key: institutionKey(text) };
  };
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
  return { alias, name };
}

export function createInstitutionAliases(db: DB) {
  const all = () =>
    db
      .select({
        id: schema.institutionAlias.id,
        alias: schema.institutionAlias.alias,
        name: schema.institutionAlias.name,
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
