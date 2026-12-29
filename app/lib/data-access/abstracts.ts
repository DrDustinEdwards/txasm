import { and, desc, eq, ne, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { sanitizeTitle } from "../richtext";
import { loadPeople, printedPeople } from "./abstract-people";
import { createAbstractSave } from "./abstract-save";
import { createAbstractsChair } from "./abstracts-chair";
import { createAbstractsShared } from "./abstracts-shared";
import { assertTakesEntries, createAbstractsEntered } from "./abstracts-entered";
import { chairsAbstract, finishesDraft } from "./own-abstract";
import {
  assertBeforeDeadline,
  assertResultStands,
  assertSubmissionOpen,
  assertSubmittable,
  authorMayEdit,
  readByReviewers,
  revisionOpen,
  wordLimitFor,
} from "./abstract-rules";
import {
  type Actor,
  type DB,
  DeadlinePassedError,
  ForbiddenError,
  isReviewer,
  NotFoundError,
  ValidationError,
} from "./core";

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
      const { authors, affiliations } = await printedPeople(db, abstractId);

      return {
        abstract,
        edition,
        asChair,
        wordLimit: await wordLimitFor(db, edition),
        authors,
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
      const rows = await db
        .select({
          id: schema.abstract.id,
          title: schema.abstract.title,
          code: schema.abstract.code,
          status: schema.abstract.status,
          updatedAt: schema.abstract.updatedAt,
          submittedAt: schema.abstract.submittedAt,
          editionId: schema.abstract.editionId,
          edition: {
            name: schema.edition.name,
            slug: schema.edition.slug,
            status: schema.edition.status,
            submissionOpensAt: schema.edition.submissionOpensAt,
            submissionDeadline: schema.edition.submissionDeadline,
          },
        })
        .from(schema.abstract)
        .innerJoin(schema.edition, eq(schema.abstract.editionId, schema.edition.id))
        .where(eq(schema.abstract.submitterId, actor.userId))
        .orderBy(desc(schema.abstract.updatedAt));
      return rows.map(({ edition, ...row }) => ({
        ...row,
        editionName: edition.name,
        editionSlug: edition.slug,
        /** Whether its author may still change it. */
        editable: authorMayEdit(edition, row.status),
      }));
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

    // Saving the form: the text, the authors and the affiliations (abstract-save.ts).
    ...createAbstractSave(db),

    async submit(actor: Actor, abstractId: string) {
      const row = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, abstractId),
      });
      if (!row) throw new NotFoundError();
      const finishing = finishesDraft(actor, row);
      if (!finishing && row.submitterId !== actor.userId) throw new ForbiddenError();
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
      } else if (finishing) {
        // An organizer may enter an abstract that came in late or on paper.
        ed = await assertTakesEntries(db, row.editionId);
      } else {
        ed = await assertBeforeDeadline(db, row.editionId);
      }

      // A draft and a revision are held to the same checks. Everything wrong comes back at once.
      await assertSubmittable(db, ed, row, await loadPeople(db, abstractId));

      // Submitting an abstract that is already submitted or under review changes nothing: its status and date stay.
      // `sent` says whether this call is the one that sent it, so the other of two clicks announces nothing.
      if (readByReviewers(row.status))
        return { ...(await this.get(actor, abstractId)), sent: false };

      if (row.status === "revise") {
        // The revision answers the decision: the old decision and its release go, and the chair decides again.
        const assigned = await db.query.reviewAssignment.findFirst({
          columns: { id: true },
          where: eq(schema.reviewAssignment.abstractId, abstractId),
        });
        // Each statement asks again that it is still the revision that was read, so a decision a chair replaced in
        // the same moment is not the one deleted.
        const stillRevise = sql`exists (select 1 from abstract where id = ${abstractId} and status = 'revise')`;
        const [, , sent] = await db.batch([
          db
            .delete(schema.decision)
            .where(and(eq(schema.decision.abstractId, abstractId), stillRevise)),
          db
            .delete(schema.decisionRelease)
            .where(and(eq(schema.decisionRelease.abstractId, abstractId), stillRevise)),
          db
            .update(schema.abstract)
            .set({ status: assigned ? "under_review" : "submitted", submittedAt: new Date() })
            // Still the revision that was read: a withdrawal that landed meanwhile is not overwritten.
            .where(and(eq(schema.abstract.id, abstractId), eq(schema.abstract.status, "revise")))
            .returning({ id: schema.abstract.id }),
        ]);
        return { ...(await this.get(actor, abstractId)), sent: sent.length > 0 };
      }

      const sent = await db
        .update(schema.abstract)
        .set({ status: "submitted", submittedAt: new Date() })
        // Still the draft that was read: a withdrawal that landed meanwhile is not overwritten.
        .where(and(eq(schema.abstract.id, abstractId), eq(schema.abstract.status, "draft")))
        .returning({ id: schema.abstract.id });
      // Read as it stands, not through get: a chair who mentors the student no longer reads it once it is submitted.
      const now = (await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, abstractId),
      }))!;
      return { ...now, sent: sent.length > 0 };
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
      // The rule: an author may withdraw until the abstract is printed in a published book, or the meeting is over; after
      // that a chair decides, because the printed record and its numbering do not change by one author's click.
      if (!asChair) {
        const edition = await db.query.edition.findFirst({
          columns: { status: true },
          where: eq(schema.edition.id, row.editionId),
        });
        if (edition?.status === "complete" || edition?.status === "archived") {
          throw new ValidationError("This meeting is over. Ask a chair to withdraw the abstract.");
        }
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
      // The status is checked in the statement too, so two withdrawals cannot both write. A talk already on the program
      // keeps its place there, hidden from the public, so a chair sees the freed slot (attention.ts, the builder).
      const [withdrawn] = await db
        .update(schema.abstract)
        .set({ status: "withdrawn", withdrawnAt: new Date() })
        .where(and(eq(schema.abstract.id, abstractId), ne(schema.abstract.status, "withdrawn")))
        .returning({ id: schema.abstract.id });
      // The other of two clicks: it withdrew nothing, so nothing is announced for it.
      if (!withdrawn) throw new ValidationError("This abstract is already withdrawn.");
      return this.get(actor, abstractId);
    },

    // The author deletes their own draft: it never reached reviewers, so nothing of it is kept (its authors and
    // affiliations go with it). Anything submitted is withdrawn instead, and a draft is its submitter's alone to delete,
    // a chair's included; one an organizer started is also the organizers'. The status is checked in the statement too, so a submit that lands first is not deleted.
    async deleteOwnDraft(actor: Actor, abstractId: string) {
      const row = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, abstractId),
      });
      if (!row) throw new NotFoundError();
      if (!finishesDraft(actor, row) && row.submitterId !== actor.userId) {
        throw new ForbiddenError();
      }
      const notDraft = () =>
        new ValidationError("Only a draft can be deleted. Withdraw a submitted abstract instead.");
      if (row.status !== "draft") throw notDraft();
      const deleted = await db
        .delete(schema.abstract)
        .where(
          and(
            eq(schema.abstract.id, abstractId),
            eq(schema.abstract.submitterId, row.submitterId),
            eq(schema.abstract.status, "draft"),
          ),
        )
        .returning({ id: schema.abstract.id });
      if (deleted.length === 0) throw notDraft();
    },

    // The chair's list of submitted abstracts (abstracts-chair.ts).
    ...createAbstractsChair(db),

    // What an organizer starts for an author (abstracts-entered.ts), and what a co-author reads (abstracts-shared.ts).
    ...createAbstractsEntered(db),
    ...createAbstractsShared(db),
  };
}
