import { index, integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { abstractCategory, createdAt, edition, pk, tsMs, updatedAt, user } from "./schema";

// The abstract table lives here, moved out of schema.ts as author was into people-schema.ts, with the mentor and
// competition columns the student award judging reads.

export const abstract = sqliteTable(
  "abstract",
  {
    id: pk(),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    submitterId: text("submitter_id") // owner / corresponding submitter account
      .notNull()
      .references(() => user.id),
    // The organizer who started it for its submitter; null when the submitter did. Plain text, not a foreign key, so
    // the record outlives the organizer's account.
    enteredById: text("entered_by_id"),
    categoryId: text("category_id").references(() => abstractCategory.id),
    title: text("title").notNull(),
    level: text("level", {
      enum: [
        "undergraduate",
        "graduate",
        "education",
        "high_school",
        "post_baccalaureate",
        "postdoctoral",
        "staff",
        "fellow",
        "faculty",
      ],
    }),
    // The decided oral or poster placement; presentationPreference is the author's request.
    format: text("format", { enum: ["oral", "poster"] }),
    // The book abstract code (for example UO1, GP3, PP2) and its provenance.
    // code_source guarantees a generated code is never shown as printed. Null for
    // null-level items (career, invited, awardee talks) that carry no code.
    code: text("code"),
    codeSource: text("code_source", { enum: ["printed", "generated"] }),
    // bodyText is the abstract body; the four section columns below are optional and unused by default.
    bodyText: text("body_text"),
    background: text("background"),
    methods: text("methods"),
    results: text("results"),
    conclusions: text("conclusions"),
    presentationPreference: text("presentation_preference", {
      enum: ["oral", "poster", "either"],
    })
      .notNull()
      .default("either"),
    status: text("status", {
      enum: ["draft", "submitted", "under_review", "revise", "accepted", "rejected", "withdrawn"],
    })
      .notNull()
      .default("draft"),
    // The student's faculty mentor, who never judges the entry (matched by email, lowercased).
    mentorName: text("mentor_name"),
    mentorEmail: text("mentor_email"),
    // The submitter's statement that any IRB, IACUC or IBC approval the work needs was obtained, or none is needed.
    approvalsConfirmed: integer("approvals_confirmed", { mode: "boolean" })
      .notNull()
      .default(false),
    // Entered in the student award competition; only undergraduate and graduate levels may be.
    inCompetition: integer("in_competition", { mode: "boolean" }).notNull().default(false),
    submittedAt: tsMs("submitted_at"),
    withdrawnAt: tsMs("withdrawn_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ix_abstract_edition").on(t.editionId),
    index("ix_abstract_submitter").on(t.submitterId),
  ],
);

// Student award judging. Judges hold a "judge" role grant for the meeting; an entry is an accepted abstract with
// in_competition set. Its format picks the rubric, and each rubric has its own scale (app/lib/rubrics.ts).

// One row per meeting once judging is touched: closed_at set means no score can change.
export const judgingRound = sqliteTable("judging_round", {
  editionId: text("edition_id")
    .primaryKey()
    .references(() => edition.id, { onDelete: "cascade" }),
  closedAt: tsMs("closed_at"),
  updatedAt: updatedAt(),
});

// Where a judge works, typed by the chair, so the judge never scores a presenter from the same institution.
export const judgeProfile = sqliteTable(
  "judge_profile",
  {
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    institution: text("institution").notNull(),
  },
  (t) => [primaryKey({ columns: [t.editionId, t.userId] })],
);

// The meeting, entry and judge columns an assignment and a declared conflict share.
const entryAndJudge = () => ({
  editionId: text("edition_id")
    .notNull()
    .references(() => edition.id, { onDelete: "cascade" }),
  abstractId: text("abstract_id")
    .notNull()
    .references(() => abstract.id, { onDelete: "cascade" }),
  judgeId: text("judge_id")
    .notNull()
    .references(() => user.id),
});

// One judge on one entry. submitted_at is set when the judge saves a full set of scores; the comment is for the chair.
export const judgeAssignment = sqliteTable(
  "judge_assignment",
  {
    id: pk(),
    ...entryAndJudge(),
    assignedById: text("assigned_by_id").references(() => user.id),
    comment: text("comment"),
    submittedAt: tsMs("submitted_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("uq_judge_assignment").on(t.abstractId, t.judgeId),
    index("ix_judge_assignment_judge").on(t.judgeId),
    index("ix_judge_assignment_edition").on(t.editionId),
  ],
);

// A conflict a judge declared themselves; it blocks any later assignment of that judge to that entry.
export const judgeConflict = sqliteTable(
  "judge_conflict",
  {
    id: pk(),
    ...entryAndJudge(),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [unique("uq_judge_conflict").on(t.abstractId, t.judgeId)],
);

// One item of a meeting's poster or oral rubric. levels says what each score means, lowest first.
export const judgingItem = sqliteTable(
  "judging_item",
  {
    id: pk(),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    rubric: text("rubric", { enum: ["poster", "oral"] }).notNull(),
    section: text("section", { enum: ["content", "delivery", "impact", "talk"] }).notNull(),
    label: text("label").notNull(),
    description: text("description"),
    levels: text("levels", { mode: "json" }).$type<string[]>(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("ix_judging_item_edition").on(t.editionId)],
);

export const judgingScore = sqliteTable(
  "judging_score",
  {
    assignmentId: text("assignment_id")
      .notNull()
      .references(() => judgeAssignment.id, { onDelete: "cascade" }),
    itemId: text("item_id")
      .notNull()
      .references(() => judgingItem.id, { onDelete: "cascade" }),
    score: integer("score").notNull(),
  },
  (t) => [primaryKey({ columns: [t.assignmentId, t.itemId] })],
);

// The single five-item rubric the two above replaced. Nothing reads or writes these two tables; they held no rows
// (production, 2026-12-24) and go in a later contract migration, which a person applies.
export const judgingCriterion = sqliteTable(
  "judging_criterion",
  {
    id: pk(),
    editionId: text("edition_id")
      .notNull()
      .references(() => edition.id, { onDelete: "cascade" }),
    section: text("section", { enum: ["content", "presentation"] }).notNull(),
    label: text("label").notNull(),
    description: text("description"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("ix_judging_criterion_edition").on(t.editionId)],
);

export const judgeScore = sqliteTable(
  "judge_score",
  {
    assignmentId: text("assignment_id")
      .notNull()
      .references(() => judgeAssignment.id, { onDelete: "cascade" }),
    criterionId: text("criterion_id")
      .notNull()
      .references(() => judgingCriterion.id, { onDelete: "cascade" }),
    score: integer("score").notNull(),
  },
  (t) => [primaryKey({ columns: [t.assignmentId, t.criterionId] })],
);
