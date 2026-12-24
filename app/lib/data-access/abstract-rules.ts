import { and, eq, isNotNull } from "drizzle-orm";
import * as schema from "../../db/schema";
import { isEmptyRichText, richTextWords } from "capsomer/behavior/rich-text-field";
import type { FieldError } from "../field-errors";
import { type AbstractStatus, DEFAULT_WORD_LIMIT, EDITION_STATUSES } from "../vocab";
import {
  type Actor,
  type DB,
  DeadlinePassedError,
  FieldErrors,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "./core";
import { deadlinePassed } from "../format";
import { chairsAbstract } from "./own-abstract";

// When an author may write an abstract and what it must hold to be submitted: the submission window, the revision
// window, and the checks a submit and an edit of a submitted abstract share.

// Whether authors may start and edit abstracts for a meeting: only at the "submission open" stage, inside the
// opens-at and deadline times when they are set. Earlier stages are not open yet; later ones, and archived
// meetings, are closed.
export function submissionWindow(
  ed: Pick<
    typeof schema.edition.$inferSelect,
    "status" | "submissionOpensAt" | "submissionDeadline"
  >,
  now = Date.now(),
): "notYet" | "open" | "closed" {
  const stage = EDITION_STATUSES.indexOf(ed.status) - EDITION_STATUSES.indexOf("submission_open");
  if (stage < 0) return "notYet";
  if (stage > 0) return "closed";
  if (ed.submissionOpensAt && now < ed.submissionOpensAt.getTime()) return "notYet";
  if (ed.submissionDeadline && deadlinePassed(ed.submissionDeadline, now)) return "closed";
  return "open";
}

export function assertSubmissionOpen(ed: Parameters<typeof submissionWindow>[0]) {
  const window = submissionWindow(ed);
  if (window === "notYet")
    throw new ValidationError("Submission is not open yet for this meeting.");
  if (window === "closed") throw new DeadlinePassedError("The submission deadline has passed.");
}

export async function assertBeforeDeadline(db: DB, editionId: string) {
  const ed = await db.query.edition.findFirst({
    where: eq(schema.edition.id, editionId),
  });
  if (!ed) throw new NotFoundError("meeting not found");
  assertSubmissionOpen(ed);
  return ed;
}

// An abstract sent back for revision stays open to its author until the program is set (the meeting reaches
// "scheduled"), whatever the submission deadline: the deadline governs new abstracts, not the answer to a decision.
export function revisionOpen(ed: Pick<typeof schema.edition.$inferSelect, "status">): boolean {
  return EDITION_STATUSES.indexOf(ed.status) < EDITION_STATUSES.indexOf("scheduled");
}

// The statuses an author may still change while the submission window is open: a draft, a submitted abstract, and one
// a reviewer is already assigned to (under review). The window, not the assignment, ends the author's hands: a chair who
// assigns reviewers early does not lock the text before the deadline (or the meeting's move to review). An abstract sent
// back for revision ("revise") is the one other the author may change, until the program is set.
function inAuthorHands(status: string): boolean {
  return status === "draft" || status === "submitted" || status === "under_review";
}

// Whether the submitter may edit now: a draft, submitted or under-review abstract inside the submission window, or one
// sent back for revision inside the revision window. Accepted, rejected, withdrawn and the rest are read-only for the
// author.
export function authorMayEdit(
  ed: Parameters<typeof submissionWindow>[0],
  abstractStatus: AbstractStatus,
  now = Date.now(),
): boolean {
  if (abstractStatus === "revise") return revisionOpen(ed);
  return inAuthorHands(abstractStatus) && submissionWindow(ed, now) === "open";
}

export async function wordLimitFor(db: DB, edition: { abstractWordLimit: number | null }) {
  if (edition.abstractWordLimit) return edition.abstractWordLimit;
  const settings = await db.query.platformSettings.findFirst({
    columns: { defaultAbstractWordLimit: true },
  });
  return settings?.defaultAbstractWordLimit ?? DEFAULT_WORD_LIMIT;
}

type SubmittableState = Pick<
  typeof schema.abstract.$inferSelect,
  "title" | "bodyText" | "level" | "categoryId" | "approvalsConfirmed"
>;

// What an abstract needs to be submitted, every part that is missing at once, each with the id of its field on the form.
export async function submitErrors(
  db: DB,
  ed: { abstractWordLimit: number | null },
  state: SubmittableState,
  authorCount: number,
): Promise<FieldError[]> {
  const errors: FieldError[] = [];
  if (isEmptyRichText(state.title)) {
    errors.push({ id: "title", text: "Add a title before submitting." });
  }
  if (authorCount < 1) {
    errors.push({ id: "authors", text: "Add at least one author before submitting." });
  }
  if (!state.bodyText || isEmptyRichText(state.bodyText)) {
    errors.push({ id: "bodyText", text: "Add the abstract body before submitting." });
  } else {
    const wordLimit = await wordLimitFor(db, ed);
    if (richTextWords(state.bodyText) > wordLimit) {
      errors.push({
        id: "bodyText",
        text: `The abstract body is over the ${wordLimit} word limit.`,
      });
    }
  }
  if (!state.level) errors.push({ id: "level", text: "Choose a level before submitting." });
  if (!state.categoryId)
    errors.push({ id: "categoryId", text: "Choose a topic before submitting." });
  if (!state.approvalsConfirmed) {
    errors.push({
      id: "approvalsConfirmed",
      text: "Confirm that any required IRB, IACUC or IBC approval was obtained, or that none is needed.",
    });
  }
  return errors;
}

// The fields of the abstract form from top to bottom: the order a summary lists what is wrong.
const FORM_ORDER = [
  "title",
  "bodyText",
  "categoryId",
  "level",
  "approvalsConfirmed",
  "affiliations",
  "authors",
];
export function inFormOrder(errors: FieldError[]): FieldError[] {
  const place = (e: FieldError) => FORM_ORDER.indexOf(e.id);
  return [...errors].sort((a, b) => place(a) - place(b));
}

// The same checks as a refusal: run when a submitted abstract is edited, so an edit cannot leave one that would not pass.
export async function assertSubmittable(
  db: DB,
  ed: { abstractWordLimit: number | null },
  state: SubmittableState,
  authorCount: number,
) {
  const errors = await submitErrors(db, ed, state, authorCount);
  if (errors.length > 0) throw new FieldErrors(errors);
}

// A submitted abstract is read by reviewers: an edit of one is held to the submit checks.
export const readByReviewers = (status: AbstractStatus) =>
  status === "submitted" || status === "under_review";

export async function authorCountOf(db: DB, abstractId: string) {
  const rows = await db
    .select({ id: schema.author.id })
    .from(schema.author)
    .where(eq(schema.author.abstractId, abstractId));
  return rows.length;
}

// The abstract, if the actor may edit it now: a chair who is not its author any time, the submitter (a chair who wrote
// it included) only before the deadline and only while it is a draft, submitted or under review.
async function requireEditableAbstract(db: DB, actor: Actor, abstractId: string) {
  const row = await db.query.abstract.findFirst({
    where: eq(schema.abstract.id, abstractId),
  });
  if (!row) throw new NotFoundError();
  const asChair = await chairsAbstract(db, actor, row);
  // A withdrawn abstract is read-only for everyone: it has left the meeting.
  if (row.status === "withdrawn" && (asChair || row.submitterId === actor.userId)) {
    throw new ValidationError("This abstract was withdrawn, so it can no longer be changed.");
  }
  if (asChair) return row;
  if (row.submitterId !== actor.userId) throw new ForbiddenError();
  if (!inAuthorHands(row.status)) {
    throw new ValidationError(
      "This abstract can no longer be changed. Ask the meeting's organizers.",
    );
  }
  await assertBeforeDeadline(db, row.editionId);
  return row;
}

/**
 * Refuses a change that would take a scored entry, or its scores, out of the results of closed judging: leaving the
 * competition, or moving between oral and poster.
 */
export async function assertResultStands(
  db: DB,
  abstract: { id: string; status: AbstractStatus; inCompetition: boolean },
) {
  if (abstract.status !== "accepted" || !abstract.inCompetition) return;
  const [scored] = await db
    .select({ id: schema.judgeAssignment.id })
    .from(schema.judgeAssignment)
    .innerJoin(schema.judgingScore, eq(schema.judgingScore.assignmentId, schema.judgeAssignment.id))
    .innerJoin(
      schema.judgingRound,
      eq(schema.judgingRound.editionId, schema.judgeAssignment.editionId),
    )
    .where(
      and(
        eq(schema.judgeAssignment.abstractId, abstract.id),
        isNotNull(schema.judgingRound.closedAt),
      ),
    )
    .limit(1);
  if (scored) {
    throw new ValidationError(
      "Judging is closed and this presentation has scores, so it stays in the competition with the format it was judged in. A chair can open judging again to change that.",
    );
  }
}

// requireEditableAbstract, plus the submitter's own abstract sent back for revision, which stays editable after
// the deadline (see revisionOpen).
export async function requireEditable(db: DB, actor: Actor, abstractId: string) {
  const row = await db.query.abstract.findFirst({ where: eq(schema.abstract.id, abstractId) });
  if (row && row.status === "revise" && row.submitterId === actor.userId) {
    const ed = await db.query.edition.findFirst({ where: eq(schema.edition.id, row.editionId) });
    if (!ed) throw new NotFoundError("meeting not found");
    if (!revisionOpen(ed)) {
      throw new DeadlinePassedError("Revisions are closed for this meeting.");
    }
    return row;
  }
  return requireEditableAbstract(db, actor, abstractId);
}
