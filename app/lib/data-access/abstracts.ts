import { and, desc, eq, ne } from "drizzle-orm";
import { inList, chunked, rowsPerInsert } from "@dustinedwards/site-runtime/d1";
import { logEvent } from "@dustinedwards/site-runtime/log";
import * as schema from "../../db/schema";
import { sanitizeBody, sanitizeTitle } from "../richtext";
import {
  ABSTRACT_FORMATS,
  ABSTRACT_LEVELS,
  type AbstractFormat,
  type AbstractLevel,
} from "../vocab";
import type { FieldError } from "../field-errors";
import { peopleErrors } from "./abstract-people";
import { createAbstractsChair } from "./abstracts-chair";
import { chairsAbstract } from "./own-abstract";
import {
  assertBeforeDeadline,
  assertResultStands,
  assertSubmissionOpen,
  assertSubmittable,
  inFormOrder,
  submitErrors,
  authorCountOf,
  readByReviewers,
  requireEditable,
  revisionOpen,
  wordLimitFor,
} from "./abstract-rules";
import {
  cleanAffiliations,
  cleanAuthors,
  type AffiliationInput,
  type AuthorInput,
  type CompetitionInput,
  competitionFields,
} from "./abstract-input";
import {
  type Actor,
  type DB,
  DeadlinePassedError,
  FieldErrors,
  ForbiddenError,
  isReviewer,
  NotFoundError,
  ValidationError,
} from "./core";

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

export type { AffiliationInput, AuthorInput } from "./abstract-input";

export function createAbstracts(db: DB) {
  return {
    async get(actor: Actor, abstractId: string) {
      const row = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, abstractId),
      });
      if (!row) throw new NotFoundError();

      // A chair who wrote or submitted it is held to the author's view: the submitter's, not a chair's.
      if (await chairsAbstract(db, actor, row)) return row;
      if (row.submitterId === actor.userId) return row;

      if (isReviewer(actor, row.editionId)) {
        const assigned = await db.query.reviewAssignment.findFirst({
          where: and(
            eq(schema.reviewAssignment.abstractId, abstractId),
            eq(schema.reviewAssignment.reviewerId, actor.userId),
          ),
        });
        if (assigned) return row;
      }
      throw new ForbiddenError();
    },

    async getForEdit(actor: Actor, abstractId: string) {
      const abstract = await this.get(actor, abstractId);
      // The form carries author emails, so an assigned reviewer, who reads blind, is not let in.
      const asChair = await chairsAbstract(db, actor, abstract);
      if (!asChair && abstract.submitterId !== actor.userId) {
        throw new ForbiddenError();
      }
      const edition = await db.query.edition.findFirst({
        where: eq(schema.edition.id, abstract.editionId),
      });
      if (!edition) throw new NotFoundError("meeting not found");
      const authors = await db
        .select()
        .from(schema.author)
        .where(eq(schema.author.abstractId, abstractId))
        .orderBy(schema.author.ordinal);
      const affiliations = await db
        .select()
        .from(schema.affiliation)
        .where(eq(schema.affiliation.abstractId, abstractId))
        .orderBy(schema.affiliation.ordinal);

      const ordinalById = new Map(affiliations.map((a) => [a.id, a.ordinal]));
      const ordinalsByAuthor = new Map<string, number[]>();
      if (authors.length > 0) {
        const links = await db
          .select()
          .from(schema.authorAffiliation)
          .where(
            inList(
              schema.authorAffiliation.authorId,
              authors.map((a) => a.id),
            ),
          );
        for (const link of links) {
          const ord = ordinalById.get(link.affiliationId);
          if (ord === undefined) continue;
          const list = ordinalsByAuthor.get(link.authorId) ?? [];
          list.push(ord);
          ordinalsByAuthor.set(link.authorId, list);
        }
      }

      return {
        abstract,
        edition,
        asChair,
        wordLimit: await wordLimitFor(db, edition),
        authors: authors.map((a) => ({
          ...a,
          affiliationOrdinals: (ordinalsByAuthor.get(a.id) ?? []).sort((x, y) => x - y),
        })),
        affiliations,
      };
    },

    async listMine(actor: Actor, editionId: string) {
      return db
        .select()
        .from(schema.abstract)
        .where(
          and(
            eq(schema.abstract.editionId, editionId),
            eq(schema.abstract.submitterId, actor.userId),
          ),
        )
        .orderBy(desc(schema.abstract.updatedAt));
    },

    // The body's word limit for a meeting: its own, else the platform default. Public, like the meeting itself.
    async wordLimit(editionId: string) {
      const ed = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
      return wordLimitFor(db, ed ?? { abstractWordLimit: null });
    },

    async listMineAll(actor: Actor) {
      return db
        .select({
          id: schema.abstract.id,
          title: schema.abstract.title,
          code: schema.abstract.code,
          status: schema.abstract.status,
          updatedAt: schema.abstract.updatedAt,
          editionId: schema.abstract.editionId,
          editionName: schema.edition.name,
          editionSlug: schema.edition.slug,
        })
        .from(schema.abstract)
        .innerJoin(schema.edition, eq(schema.abstract.editionId, schema.edition.id))
        .where(eq(schema.abstract.submitterId, actor.userId))
        .orderBy(desc(schema.abstract.updatedAt));
    },

    // Start a new draft owned by the actor. The meeting's submission must be open (submissionWindow).
    async create(actor: Actor, input: { editionId: string; title: string }) {
      const ed = await db.query.edition.findFirst({
        where: eq(schema.edition.id, input.editionId),
      });
      if (!ed) throw new NotFoundError("meeting not found");
      assertSubmissionOpen(ed);
      const [created] = await db
        .insert(schema.abstract)
        .values({
          editionId: input.editionId,
          submitterId: actor.userId,
          title: sanitizeTitle(input.title ?? ""),
          status: "draft",
        })
        .returning();
      return created;
    },

    // Sanitizes the title (em) and sections (em, sup, sub) on every write.
    async update(actor: Actor, abstractId: string, patch: Partial<AbstractInput>) {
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

      if (set.inCompetition === false || (set.format !== undefined && set.format !== row.format)) {
        await assertResultStands(db, row);
      }

      // A submitted abstract keeps passing the submit checks when its author edits it: it cannot be saved over the word limit or without a
      // level, topic, title or body.
      // A chair fixing a field is not held to the rest of the abstract (an imported or half-filled one stays editable).
      if (readByReviewers(row.status) && !(await chairsAbstract(db, actor, row))) {
        const ed = await db.query.edition.findFirst({
          where: eq(schema.edition.id, row.editionId),
        });
        await assertSubmittable(
          db,
          ed ?? { abstractWordLimit: null },
          { ...row, ...set },
          await authorCountOf(db, abstractId),
        );
      }

      if (Object.keys(set).length > 0) {
        await db.update(schema.abstract).set(set).where(eq(schema.abstract.id, abstractId));
      }
      return this.get(actor, abstractId);
    },

    // Replace the abstract's affiliations, authors and their links as one set, ordinals by position (an author's
    // affiliationOrdinals name affiliations by position). Every field is checked before anything is written, then the
    // deletes and inserts go to D1 in one batch, which D1 runs as a transaction: a failed statement rolls the whole
    // batch back (https://developers.cloudflare.com/d1/worker-api/d1-database/#batch). A bad save leaves the old lists.
    async setContributors(
      actor: Actor,
      abstractId: string,
      input: { affiliations: AffiliationInput[]; authors: AuthorInput[] },
    ) {
      const row = await requireEditable(db, actor, abstractId);
      const affiliations = cleanAffiliations(input.affiliations).map((a, i) => ({
        ...a,
        id: crypto.randomUUID(),
        abstractId,
        ordinal: i + 1,
      }));
      const cleaned = cleanAuthors(input.authors);
      if (
        readByReviewers(row.status) &&
        !(await chairsAbstract(db, actor, row)) &&
        cleaned.length < 1
      ) {
        throw new ValidationError("A submitted abstract needs at least one author.");
      }
      // An author who has an account is linked to it, so the conflict-of-interest
      // check and account erase find them by id, not only by email.
      const emails = [...new Set(cleaned.flatMap((a) => (a.email ? [a.email.toLowerCase()] : [])))];
      const accounts = emails.length
        ? await db
            .select({ id: schema.user.id, email: schema.user.email })
            .from(schema.user)
            .where(inList(schema.user.email, emails))
        : [];
      const userByEmail = new Map(accounts.map((u) => [u.email.toLowerCase(), u.id]));
      const authors = cleaned.map((a, i) => ({
        id: crypto.randomUUID(),
        userId: a.email ? (userByEmail.get(a.email.toLowerCase()) ?? null) : null,
        abstractId,
        ordinal: i + 1,
        firstName: a.firstName,
        lastName: a.lastName,
        email: a.email,
        isPresenting: a.isPresenting,
        isCorresponding: a.isCorresponding,
      }));
      // An ordinal past the list is dropped, and a repeated one linked once (the
      // link's primary key would refuse it, and with it the whole save).
      const links = cleaned.flatMap((a, i) =>
        [...new Set(a.affiliationOrdinals)]
          .filter((ord) => ord >= 1 && ord <= affiliations.length)
          .map((ord) => ({ authorId: authors[i].id, affiliationId: affiliations[ord - 1].id })),
      );

      // Each insert stays under D1's bound-parameter cap: affiliation binds 7
      // columns per row, author 10 (with user_id and created_at), a link 2.
      await db.batch([
        db.delete(schema.author).where(eq(schema.author.abstractId, abstractId)),
        db.delete(schema.affiliation).where(eq(schema.affiliation.abstractId, abstractId)),
        ...chunked(affiliations, rowsPerInsert(7)).map((part) =>
          db.insert(schema.affiliation).values(part),
        ),
        ...chunked(authors, rowsPerInsert(10)).map((part) => db.insert(schema.author).values(part)),
        ...chunked(links, rowsPerInsert(2)).map((part) =>
          db.insert(schema.authorAffiliation).values(part),
        ),
      ]);
      return { affiliations: affiliations.length, authors: authors.length, links: links.length };
    },

    async submit(actor: Actor, abstractId: string) {
      const row = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, abstractId),
      });
      if (!row) throw new NotFoundError();
      if (row.submitterId !== actor.userId) throw new ForbiddenError();
      // A decided or withdrawn abstract stays as it is. A draft is submitted, and one sent back for revision is
      // submitted again.
      if (row.status === "accepted" || row.status === "rejected" || row.status === "withdrawn") {
        throw new ValidationError("This abstract can no longer be submitted.");
      }

      let ed;
      if (row.status === "revise") {
        ed = await db.query.edition.findFirst({ where: eq(schema.edition.id, row.editionId) });
        if (!ed) throw new NotFoundError("meeting not found");
        if (!revisionOpen(ed))
          throw new DeadlinePassedError("Revisions are closed for this meeting.");
      } else {
        ed = await assertBeforeDeadline(db, row.editionId);
      }

      const errors = await submitErrors(db, ed, row, await authorCountOf(db, abstractId));

      // Submitting an abstract that is already submitted or under review changes nothing: its status and date stay.
      if (readByReviewers(row.status)) {
        if (errors.length > 0) throw new FieldErrors(inFormOrder(errors));
        return this.get(actor, abstractId);
      }

      // A draft and a revision are held to the same checks on the people. Everything wrong comes back at once.
      errors.push(...(await peopleErrors(db, abstractId, row.title)));
      if (errors.length > 0) throw new FieldErrors(inFormOrder(errors));

      if (row.status === "revise") {
        // The revision answers the decision: the old decision and its release go, and the chair decides again.
        const assigned = await db.query.reviewAssignment.findFirst({
          columns: { id: true },
          where: eq(schema.reviewAssignment.abstractId, abstractId),
        });
        await db.batch([
          db.delete(schema.decision).where(eq(schema.decision.abstractId, abstractId)),
          db
            .delete(schema.decisionRelease)
            .where(eq(schema.decisionRelease.abstractId, abstractId)),
          db
            .update(schema.abstract)
            .set({ status: assigned ? "under_review" : "submitted", submittedAt: new Date() })
            // Still the revision that was read: a withdrawal that landed meanwhile is not overwritten.
            .where(and(eq(schema.abstract.id, abstractId), eq(schema.abstract.status, "revise"))),
        ]);
        return this.get(actor, abstractId);
      }

      await db
        .update(schema.abstract)
        .set({ status: "submitted", submittedAt: new Date() })
        // Still the draft that was read: a withdrawal that landed meanwhile is not overwritten.
        .where(and(eq(schema.abstract.id, abstractId), eq(schema.abstract.status, "draft")));
      return this.get(actor, abstractId);
    },

    async withdraw(actor: Actor, abstractId: string) {
      const row = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, abstractId),
      });
      if (!row) throw new NotFoundError();
      const asChair = await chairsAbstract(db, actor, row);
      if (!asChair && row.submitterId !== actor.userId) {
        throw new ForbiddenError();
      }
      if (row.status === "withdrawn") {
        throw new ValidationError("This abstract is already withdrawn.");
      }
      await assertResultStands(db, row);
      // The rule: an author may withdraw until the abstract is printed in a published book; after that a chair
      // decides, because the printed record and its numbering do not change by one author's click.
      if (!asChair) {
        const [printed] = await db
          .select({ id: schema.bookEntry.id })
          .from(schema.bookEntry)
          .innerJoin(schema.abstractBook, eq(schema.abstractBook.id, schema.bookEntry.bookId))
          .where(
            and(
              eq(schema.bookEntry.abstractId, abstractId),
              eq(schema.abstractBook.status, "published"),
            ),
          )
          .limit(1);
        if (printed) {
          throw new ValidationError(
            "This abstract is in the published abstract book. Ask a chair to withdraw it.",
          );
        }
      }
      // The status is checked in the statement too, so two withdrawals cannot both write. A withdrawn talk
      // leaves the program in the same batch, so the status and the freed slot cannot disagree; the chair
      // finds the freed slot in the log.
      const [, freed] = await db.batch([
        db
          .update(schema.abstract)
          .set({ status: "withdrawn", withdrawnAt: new Date() })
          .where(and(eq(schema.abstract.id, abstractId), ne(schema.abstract.status, "withdrawn"))),
        db
          .delete(schema.programItem)
          .where(eq(schema.programItem.abstractId, abstractId))
          .returning({ id: schema.programItem.id, sessionId: schema.programItem.sessionId }),
      ]);
      if (freed.length > 0) {
        logEvent("abstract_withdrawn_unscheduled", {
          abstractId,
          editionId: row.editionId,
          wasStatus: row.status,
          sessionIds: freed.map((f) => f.sessionId),
        });
      }
      return this.get(actor, abstractId);
    },

    // The author deletes their own draft: it never reached reviewers, so nothing of it is kept (its authors and
    // affiliations go with it). Anything submitted is withdrawn instead, and a draft is its submitter's alone to delete,
    // a chair's included. The status is checked in the statement too, so a submit that lands first is not deleted.
    async deleteOwnDraft(actor: Actor, abstractId: string) {
      const row = await db.query.abstract.findFirst({
        columns: { id: true, submitterId: true, status: true },
        where: eq(schema.abstract.id, abstractId),
      });
      if (!row) throw new NotFoundError();
      if (row.submitterId !== actor.userId) throw new ForbiddenError();
      const notDraft = () =>
        new ValidationError("Only a draft can be deleted. Withdraw a submitted abstract instead.");
      if (row.status !== "draft") throw notDraft();
      const deleted = await db
        .delete(schema.abstract)
        .where(
          and(
            eq(schema.abstract.id, abstractId),
            eq(schema.abstract.submitterId, actor.userId),
            eq(schema.abstract.status, "draft"),
          ),
        )
        .returning({ id: schema.abstract.id });
      if (deleted.length === 0) throw notDraft();
    },

    // The chair's list of submitted abstracts (abstracts-chair.ts).
    ...createAbstractsChair(db),
  };
}
