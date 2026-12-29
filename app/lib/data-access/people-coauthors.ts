// Who is printed beside whom. The same name at two institutions that do not fit is usually two people, unless the
// two share a co-author: someone who moved keeps publishing with the people they worked with. The matching
// (people-match.ts) asks this only after the institutions themselves have failed to fit.
import { and, asc, eq, inArray } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { AbstractStatus } from "../vocab";
import type { DB } from "./core";
import { inRealMeeting } from "./real-only";
import { compatible, initialOnly, normalizeName } from "./people-names";

// Only an abstract that is in play makes a person: a draft, a withdrawn or a rejected abstract does not.
export const LINKABLE_STATUSES: AbstractStatus[] = [
  "submitted",
  "under_review",
  "revise",
  "accepted",
];

interface Printed {
  abstractId: string;
  /** The first affiliation printed for the author, whole. */
  line: string | null;
}

/**
 * Whether every institution printed for a name is tied to the others. Institutions that fit each other are one
 * group; two groups are tied when some other name is printed on an abstract of each. True when the ties leave one
 * group, which then also has to fit `known`, the institution of the person already on record, when there is one.
 */
function joinedByCoauthors(
  rows: ReadonlyArray<{ institution: string; beside: ReadonlySet<string> }>,
  known?: string,
): boolean {
  if (rows.length === 0 || rows.some((r) => !r.institution)) return false;
  const groups: Array<{ institutions: string[]; beside: Set<string> }> = [];
  for (const row of rows) {
    const group = groups.find((g) => g.institutions.every((i) => compatible(i, row.institution)));
    if (group) {
      group.institutions.push(row.institution);
      for (const name of row.beside) group.beside.add(name);
    } else groups.push({ institutions: [row.institution], beside: new Set(row.beside) });
  }
  if (known && !groups.some((g) => g.institutions.every((i) => compatible(i, known)))) return false;
  // Join groups that share a name until nothing more joins.
  const tied = [groups[0]];
  const loose = groups.slice(1);
  for (let found = true; found && loose.length > 0;) {
    const at = loose.findIndex((g) =>
      tied.some((t) => [...g.beside].some((name) => t.beside.has(name))),
    );
    found = at >= 0;
    if (found) tied.push(...loose.splice(at, 1));
  }
  return loose.length === 0;
}

export interface Coauthors {
  /** `read` turns a printed line into its comparable institution; `known` is the person's own, when one exists. */
  joins(name: string, read: (line: string | null) => string, known?: string): boolean;
}

/** Every author of an abstract in play, linked to a person or not: the rows the question is asked of. */
export async function loadCoauthors(db: DB): Promise<Coauthors> {
  const authors = await db
    .select({
      id: schema.author.id,
      abstractId: schema.author.abstractId,
      firstName: schema.author.firstName,
      lastName: schema.author.lastName,
    })
    .from(schema.author)
    .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
    // A test meeting's authors are nobody's co-authors (docs/test-meeting.md).
    .where(
      and(
        inArray(schema.abstract.status, LINKABLE_STATUSES),
        inRealMeeting(schema.abstract.editionId),
      ),
    );
  const affiliations = await db
    .select({
      authorId: schema.authorAffiliation.authorId,
      institution: schema.affiliation.institution,
    })
    .from(schema.authorAffiliation)
    .innerJoin(
      schema.affiliation,
      eq(schema.affiliation.id, schema.authorAffiliation.affiliationId),
    )
    .orderBy(asc(schema.affiliation.ordinal));
  const first = new Map<string, string>();
  for (const a of affiliations) if (!first.has(a.authorId)) first.set(a.authorId, a.institution);

  const byName = new Map<string, Printed[]>();
  const onAbstract = new Map<string, Set<string>>();
  for (const a of authors) {
    const key = normalizeName(`${a.firstName} ${a.lastName}`);
    if (!key) continue;
    byName.set(key, [
      ...(byName.get(key) ?? []),
      { abstractId: a.abstractId, line: first.get(a.id) ?? null },
    ]);
    onAbstract.set(a.abstractId, (onAbstract.get(a.abstractId) ?? new Set()).add(key));
  }
  return {
    joins(name, read, known) {
      const rows = (byName.get(name) ?? []).map((row) => {
        // An initial and a surname beside two rows ties nothing: it is many people.
        const beside = new Set(
          [...(onAbstract.get(row.abstractId) ?? [])].filter((n) => n !== name && !initialOnly(n)),
        );
        return { institution: read(row.line), beside };
      });
      return joinedByCoauthors(rows, known);
    },
  };
}
