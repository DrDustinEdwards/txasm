import { and, eq } from "drizzle-orm";
import { chunked, inList, rowsPerInsert, runBatch } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { sanitizeBody, sanitizeTitle } from "../richtext";
import {
  ABSTRACT_FORMATS,
  ABSTRACT_LEVELS,
  type AbstractFormat,
  type AbstractLevel,
} from "../vocab";
import type { FieldError } from "../field-errors";
import { loadPeople } from "./abstract-people";
import {
  type AffiliationInput,
  type AuthorInput,
  cleanAffiliations,
  cleanAuthors,
  type CompetitionInput,
  competitionFields,
} from "./abstract-input";
import {
  assertResultStands,
  assertSubmittable,
  readByReviewers,
  requireEditable,
} from "./abstract-rules";
import { chairsAbstract } from "./own-abstract";
import { sameName } from "./people-names";
import { type Actor, type DB, FieldErrors, NotFoundError, ValidationError } from "./core";

// Topic (categoryId), level and format organize an abstract; bodyText is its body, the four sections optional.
export interface AbstractInput extends CompetitionInput {
  editionId: string;
  title: string;
  categoryId?: string; // topic axis
  level?: AbstractLevel | null;
  format?: AbstractFormat | null;
  bodyText?: string;
  background?: string;
  methods?: string;
  results?: string;
  conclusions?: string;
  presentationPreference?: "oral" | "poster" | "either";
}

export interface ContributorsInput {
  affiliations: AffiliationInput[];
  authors: AuthorInput[];
}

type AuthorRow = typeof schema.author.$inferSelect;
type CleanAuthor = ReturnType<typeof cleanAuthors>[number];

const sameAddress = (row: AuthorRow, a: CleanAuthor) =>
  !!a.email && row.email?.trim().toLowerCase() === a.email.toLowerCase();
const sameAuthorName = (row: AuthorRow, a: CleanAuthor) =>
  sameName(`${row.firstName} ${row.lastName}`, `${a.firstName} ${a.lastName}`);

/**
 * The row each author already has on the abstract, matched by address and then by name. A certificate's link carries the
 * row's id, so an author keeps theirs through every save.
 */
function rowsKept(rows: AuthorRow[], authors: CleanAuthor[]): Map<CleanAuthor, AuthorRow> {
  const left = new Set(rows);
  const kept = new Map<CleanAuthor, AuthorRow>();
  // Two authors can share an address, so the name settles those first.
  const rules = [
    (row: AuthorRow, a: CleanAuthor) => sameAddress(row, a) && sameAuthorName(row, a),
    sameAddress,
    sameAuthorName,
  ];
  for (const matches of rules) {
    for (const author of authors) {
      if (kept.has(author)) continue;
      const row = [...left].find((r) => matches(r, author));
      if (!row) continue;
      kept.set(author, row);
      left.delete(row);
    }
  }
  return kept;
}

/** The affiliations, authors and links to write, ordinals by position, and who the authors are for the submit checks. */
async function contributorRows(db: DB, abstractId: string, input: ContributorsInput) {
  const typed = cleanAffiliations(input.affiliations);
  const authors = cleanAuthors(input.authors);
  const emails = [...new Set(authors.flatMap((a) => (a.email ? [a.email.toLowerCase()] : [])))];
  const [accounts, existing] = await Promise.all([
    // An author who has an account is linked to it, so the conflict-of-interest check and account erase find them by
    // id, not only by email.
    emails.length
      ? db
          .select({ id: schema.user.id, email: schema.user.email })
          .from(schema.user)
          .where(inList(schema.user.email, emails))
      : [],
    db.select().from(schema.author).where(eq(schema.author.abstractId, abstractId)),
  ]);
  const userByEmail = new Map(accounts.map((u) => [u.email.toLowerCase(), u.id]));
  const kept = rowsKept(existing, authors);

  // The authors' ticks number the rows as typed; a blank row is dropped, so each tick is followed to its own row.
  const idByRow = new Map(typed.map((a) => [a.row, crypto.randomUUID()]));
  const affiliationRows = typed.map(({ row, ...a }, i) => ({
    ...a,
    id: idByRow.get(row)!,
    abstractId,
    ordinal: i + 1,
  }));
  const links: { authorId: string; affiliationId: string }[] = [];
  const authorRows = authors.map((author, i) => {
    const { affiliationOrdinals, ...a } = author;
    const was = kept.get(author);
    const id = was?.id ?? crypto.randomUUID();
    // The person stays linked unless another address was typed over theirs.
    const same = was && (!was.email || !a.email || sameAddress(was, author)) ? was : null;
    for (const row of new Set(affiliationOrdinals)) {
      const affiliationId = idByRow.get(row);
      if (affiliationId) links.push({ authorId: id, affiliationId });
    }
    return {
      ...a,
      id,
      abstractId,
      ordinal: i + 1,
      // The account follows the address: one cleared from the line ends that account's reading of the abstract.
      userId: a.email
        ? userByEmail.get(a.email.toLowerCase()) || (same?.userId ?? null)
        : was?.email
          ? null
          : (same?.userId ?? null),
      personId: same?.personId ?? null,
      createdAt: was?.createdAt ?? new Date(),
    };
  });
  const affiliated = new Set(links.map((l) => l.authorId));
  return {
    affiliationRows,
    authorRows,
    links,
    people: {
      authors: authorRows.map((a) => ({ ...a, affiliated: affiliated.has(a.id) })),
      affiliationCount: affiliationRows.length,
    },
  };
}

/** Deletes the abstract's lists and writes the new ones, each insert under D1's cap on bound parameters. */
const replaceContributors = (
  db: DB,
  abstractId: string,
  { affiliationRows, authorRows, links }: Awaited<ReturnType<typeof contributorRows>>,
) => [
  db.delete(schema.author).where(eq(schema.author.abstractId, abstractId)),
  db.delete(schema.affiliation).where(eq(schema.affiliation.abstractId, abstractId)),
  ...chunked(affiliationRows, rowsPerInsert(8)).map((part) =>
    db.insert(schema.affiliation).values(part),
  ),
  ...chunked(authorRows, rowsPerInsert(11)).map((part) => db.insert(schema.author).values(part)),
  ...chunked(links, rowsPerInsert(2)).map((part) =>
    db.insert(schema.authorAffiliation).values(part),
  ),
];

export function createAbstractSave(db: DB) {
  return {
    // Saves the text and, when they are given, the authors and affiliations, replaced as one set (an author's
    // affiliationOrdinals name affiliations by their place in the list as sent). Everything is checked before anything is
    // written, and it is written in one batch, so a refused save leaves the abstract as it was. The title (em) and the
    // sections (em, sup, sub) are sanitized on every write.
    async update(
      actor: Actor,
      abstractId: string,
      patch: Partial<AbstractInput>,
      contributors?: ContributorsInput,
    ) {
      const row = await requireEditable(db, actor, abstractId);

      const set: Partial<typeof schema.abstract.$inferInsert> = {};
      if (patch.title !== undefined) set.title = sanitizeTitle(patch.title);
      if (patch.background !== undefined) {
        set.background = sanitizeBody(patch.background);
      }
      if (patch.methods !== undefined) set.methods = sanitizeBody(patch.methods);
      if (patch.results !== undefined) set.results = sanitizeBody(patch.results);
      if (patch.conclusions !== undefined) {
        set.conclusions = sanitizeBody(patch.conclusions);
      }
      if (patch.bodyText !== undefined) {
        set.bodyText = sanitizeBody(patch.bodyText);
      }
      if (patch.presentationPreference !== undefined) {
        set.presentationPreference = patch.presentationPreference;
      }
      if (patch.categoryId !== undefined) {
        // A topic of another meeting would drop the abstract from the listing, program and book.
        const category = patch.categoryId
          ? await db.query.abstractCategory.findFirst({
              where: and(
                eq(schema.abstractCategory.id, patch.categoryId),
                eq(schema.abstractCategory.editionId, row.editionId),
              ),
            })
          : null;
        set.categoryId = category?.id ?? null;
      }
      const levelErrors: FieldError[] = [];
      if (patch.level !== undefined) {
        if (patch.level !== null && !ABSTRACT_LEVELS.includes(patch.level)) {
          levelErrors.push({ id: "level", text: "Choose a valid level." });
        } else set.level = patch.level ?? null;
      }
      if (patch.format !== undefined) {
        if (patch.format !== null && !ABSTRACT_FORMATS.includes(patch.format)) {
          throw new ValidationError("Format must be oral or poster.");
        }
        set.format = patch.format ?? null;
      }

      const level = set.level === undefined ? row.level : set.level;
      try {
        Object.assign(set, competitionFields(patch, level, row.inCompetition));
      } catch (error) {
        if (!(error instanceof FieldErrors)) throw error;
        throw new FieldErrors([...levelErrors, ...error.fields]);
      }
      if (levelErrors.length > 0) throw new FieldErrors(levelErrors);

      const moved = (["format", "level", "categoryId"] as const).some(
        (key) => set[key] !== undefined && set[key] !== row[key],
      );
      if (set.inCompetition === false || moved) {
        await assertResultStands(db, row);
      }

      const lists = contributors ? await contributorRows(db, abstractId, contributors) : null;
      // An abstract that reviewers read keeps passing the submit checks when its author edits it. A chair fixing a field
      // is not held to the rest of the abstract (an imported or half-filled one stays editable).
      if (readByReviewers(row.status) && !(await chairsAbstract(db, actor, row))) {
        const ed = await db.query.edition.findFirst({
          where: eq(schema.edition.id, row.editionId),
        });
        await assertSubmittable(
          db,
          ed ?? { abstractWordLimit: null },
          { ...row, ...set },
          lists?.people ?? (await loadPeople(db, abstractId)),
        );
      }

      await runBatch(db, [
        ...(Object.keys(set).length > 0
          ? [
              db
                .update(schema.abstract)
                .set(set)
                // Still in the status it was allowed in: a withdrawal or a decision that landed meanwhile is not written over.
                .where(
                  and(eq(schema.abstract.id, abstractId), eq(schema.abstract.status, row.status)),
                ),
            ]
          : []),
        ...(lists ? replaceContributors(db, abstractId, lists) : []),
      ]);
      const saved = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, abstractId),
      });
      if (!saved) throw new NotFoundError();
      return saved;
    },
  };
}
