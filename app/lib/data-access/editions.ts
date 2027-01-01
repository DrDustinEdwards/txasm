import { and, count, desc, eq, inArray, notInArray, or, type SQLWrapper, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import {
  EDITION_STATUSES,
  type EditionStatus,
  PAYMENT_INSTRUCTIONS_MAX,
  SEASONS,
  type Season,
  WORD_LIMIT_MAX,
} from "../vocab";
import {
  type Actor,
  type DB,
  ForbiddenError,
  can,
  readsMeeting,
  isAdmin,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";
import { PROGRAM_PUBLIC_STATUSES, abstractsArePublic } from "./program-model";
import { registrationWindow } from "./registrations";
import { submissionWindow } from "./abstract-rules";
import { assertStageReady, createEditionSetup, EDITION_COLUMNS } from "./edition-setup";
import { publicEditionSummary, type PublicMeeting } from "./public-abstracts";
import { realMeeting } from "./real-only";
import { membershipEnd } from "./membership";
import { runBatch } from "@dustinedwards/site-runtime/d1";

/** One public meeting's accepted abstracts by how they were presented: what the Meetings page chart draws. */
export interface AbstractMix {
  slug: string;
  year: number;
  season: Season;
  oral: number;
  poster: number;
}

export interface EditionPatch {
  status?: EditionStatus;
  registrationOpensAt?: Date | null;
  registrationClosesAt?: Date | null;
  submissionOpensAt?: Date | null;
  submissionDeadline?: Date | null;
  reviewDeadline?: Date | null;
  abstractsPublicAt?: Date | null;
  abstractWordLimit?: number | null;
  meetingStartsAt?: Date | null;
  meetingEndsAt?: Date | null;
  venueName?: string | null;
  venueAddress?: string | null;
  city?: string | null;
  paymentInstructions?: string | null;
}

// Meetings newest first by year and season (in one year the spring meeting comes before the fall one, so fall is listed
// first), the order every meeting list reads in. An old meeting has no start date, so the date cannot order them.
const newestFirst = [
  desc(schema.edition.year),
  sql`CASE ${schema.edition.season} ${sql.join(
    SEASONS.map((season, i) => sql`WHEN ${season} THEN ${i}`),
    sql` `,
  )} END DESC`,
];

export function createEditions(db: DB) {
  return {
    ...createEditionSetup(db),
    // Every meeting, for whoever picks one to work on: an admin, and an officer given Meetings or Registrations.
    async list(actor: Actor) {
      if (!can(actor, "meetings") && !can(actor, "registrations")) throw new ForbiddenError();
      return db
        .select(EDITION_COLUMNS)
        .from(schema.edition)
        .orderBy(...newestFirst);
    },

    // The meetings to link a document or an award to, by name, for an officer given Content or Awards.
    async names(actor: Actor) {
      if (!can(actor, "content") && !can(actor, "awards")) throw new ForbiddenError();
      return db
        .select({ id: schema.edition.id, name: schema.edition.name })
        .from(schema.edition)
        .orderBy(...newestFirst);
    },

    // The meetings the actor chairs: every meeting for an admin, the granted ones for a chair. The chair landing page.
    async listForChair(actor: Actor) {
      const ids = actor.grants.flatMap((g) =>
        g.role === "chair" && g.editionId ? [g.editionId] : [],
      );
      if (!isAdmin(actor) && ids.length === 0) throw new ForbiddenError();
      return db
        .select(EDITION_COLUMNS)
        .from(schema.edition)
        .where(isAdmin(actor) ? undefined : inArray(schema.edition.id, ids))
        .orderBy(...newestFirst);
    },

    // Chair-readable: chair-gated pages (program, speakers, book) load their
    // edition through this, and so do the pages an officer's Meetings or Registrations area opens (readsMeeting).
    async getById(actor: Actor, editionId: string) {
      if (!readsMeeting(actor, editionId)) throw new ForbiddenError();
      const [row] = await db
        .select(EDITION_COLUMNS)
        .from(schema.edition)
        .where(eq(schema.edition.id, editionId));
      if (!row) throw new NotFoundError();
      return row;
    },

    // Admin edit of status and the registration and submission windows. A
    // deadline cannot fall before its matching opens-at when both are set.
    async update(actor: Actor, editionId: string, patch: EditionPatch) {
      if (!can(actor, "meetings", editionId)) throw new ForbiddenError();
      const row = await db.query.edition.findFirst({
        where: eq(schema.edition.id, editionId),
      });
      if (!row) throw new NotFoundError();

      if (patch.status && !EDITION_STATUSES.includes(patch.status)) {
        throw new ValidationError("Unknown meeting status.");
      }

      const regOpens =
        patch.registrationOpensAt !== undefined
          ? patch.registrationOpensAt
          : row.registrationOpensAt;
      const regCloses =
        patch.registrationClosesAt !== undefined
          ? patch.registrationClosesAt
          : row.registrationClosesAt;
      if (regOpens && regCloses && regCloses.getTime() < regOpens.getTime()) {
        throw new ValidationError("Registration deadline cannot be before registration opens.");
      }

      const subOpens =
        patch.submissionOpensAt !== undefined ? patch.submissionOpensAt : row.submissionOpensAt;
      const subDeadline =
        patch.submissionDeadline !== undefined ? patch.submissionDeadline : row.submissionDeadline;
      if (subOpens && subDeadline && subDeadline.getTime() < subOpens.getTime()) {
        throw new ValidationError("Submission deadline cannot be before submission opens.");
      }

      const meetStarts =
        patch.meetingStartsAt !== undefined ? patch.meetingStartsAt : row.meetingStartsAt;
      const meetEnds = patch.meetingEndsAt !== undefined ? patch.meetingEndsAt : row.meetingEndsAt;
      if (meetStarts && meetEnds && meetEnds.getTime() < meetStarts.getTime()) {
        throw new ValidationError("The meeting cannot end before it starts.");
      }

      // A scheduled meeting keeps its start date when the stage is not part of the change.
      if (!patch.status && patch.meetingStartsAt !== undefined) {
        await assertStageReady(row.status, meetStarts, async () => true);
      }
      // A meeting already taking abstracts keeps its stage when its topics change.
      if (patch.status && (patch.status === "scheduled" || patch.status !== row.status)) {
        await assertStageReady(patch.status, meetStarts, async () => {
          const topic = await db.query.abstractCategory.findFirst({
            columns: { id: true },
            where: eq(schema.abstractCategory.editionId, editionId),
          });
          return Boolean(topic);
        });
      }

      const set: Partial<typeof schema.edition.$inferInsert> = {};
      if (patch.status !== undefined) set.status = patch.status;
      if (patch.registrationOpensAt !== undefined) {
        set.registrationOpensAt = patch.registrationOpensAt;
      }
      if (patch.registrationClosesAt !== undefined) {
        set.registrationClosesAt = patch.registrationClosesAt;
      }
      if (patch.submissionOpensAt !== undefined) {
        set.submissionOpensAt = patch.submissionOpensAt;
      }
      if (patch.submissionDeadline !== undefined) {
        set.submissionDeadline = patch.submissionDeadline;
      }
      if (patch.reviewDeadline !== undefined) set.reviewDeadline = patch.reviewDeadline;
      if (patch.abstractsPublicAt !== undefined) set.abstractsPublicAt = patch.abstractsPublicAt;
      if (patch.abstractWordLimit !== undefined) {
        if (
          patch.abstractWordLimit !== null &&
          (!Number.isInteger(patch.abstractWordLimit) ||
            patch.abstractWordLimit < 1 ||
            patch.abstractWordLimit > WORD_LIMIT_MAX)
        ) {
          throw new ValidationError(
            `The word limit is a whole number from 1 to ${WORD_LIMIT_MAX}.`,
          );
        }
        set.abstractWordLimit = patch.abstractWordLimit;
      }
      if (patch.meetingStartsAt !== undefined) {
        set.meetingStartsAt = patch.meetingStartsAt;
      }
      if (patch.meetingEndsAt !== undefined) {
        set.meetingEndsAt = patch.meetingEndsAt;
      }
      if (patch.venueName !== undefined) {
        set.venueName = patch.venueName?.trim() || null;
      }
      if (patch.venueAddress !== undefined) {
        set.venueAddress = patch.venueAddress?.trim() || null;
      }
      if (patch.city !== undefined) {
        set.city = patch.city?.trim() || null;
      }
      if (patch.paymentInstructions !== undefined) {
        const instructions = patch.paymentInstructions?.trim() ?? "";
        if (instructions.length > PAYMENT_INSTRUCTIONS_MAX) {
          throw new ValidationError(
            `Keep the payment instructions under ${PAYMENT_INSTRUCTIONS_MAX.toLocaleString("en-US")} characters.`,
          );
        }
        set.paymentInstructions = instructions || null;
      }

      if (Object.keys(set).length > 0) {
        const save = db.update(schema.edition).set(set).where(eq(schema.edition.id, editionId));
        const ends = patch.meetingEndsAt;
        if (ends === undefined || ends?.getTime() === row.meetingEndsAt?.getTime()) await save;
        else {
          // A membership runs a year past its meeting's end (membershipEnd), so it moves with that date; with no end
          // date it runs a year from the registration.
          await runBatch(db, [
            save,
            db
              .update(schema.membership)
              .set({
                endsAt: ends
                  ? membershipEnd(ends, ends)
                  : sql`cast(strftime('%s', starts_at / 1000, 'unixepoch', '+1 year') as integer) * 1000 + starts_at % 1000`,
              })
              .where(
                and(
                  eq(schema.membership.editionId, editionId),
                  eq(schema.membership.kind, "registration"),
                ),
              ),
          ]);
        }
      }
      return this.getById(actor, editionId);
    },

    // Public archive index: every edition at a public stage (scheduled,
    // complete, archived), newest first, each with its accepted-abstract count.
    // No actor: it exposes only meeting metadata and counts, not abstracts.
    // With `slug`, only that meeting (none when it is not public).
    async listPublic(only?: { slug: string }): Promise<PublicMeeting[]> {
      // One trip: the count rides along as a subquery, so a page that reads this beside other reads waits on it once.
      const rows = await db
        .select({
          ...EDITION_COLUMNS,
          accepted:
            sql<number>`(select count(*) from abstract a where a.edition_id = ${schema.edition}.id and a.status = 'accepted')`.mapWith(
              Number,
            ),
        })
        .from(schema.edition)
        .where(
          and(
            realMeeting,
            inArray(schema.edition.status, [...PROGRAM_PUBLIC_STATUSES]),
            only ? eq(schema.edition.slug, only.slug) : undefined,
          ),
        )
        .orderBy(...newestFirst);
      return rows.map(({ accepted, ...ed }) => ({
        ...publicEditionSummary(ed),
        status: ed.status,
        // A scheduled meeting's abstracts are counted, and so linked, only once they are public.
        abstractCount: abstractsArePublic(ed) ? accepted : 0,
      }));
    },

    /**
     * What the public chart of accepted abstracts draws: for each public meeting whose abstracts are public, how many
     * accepted abstracts went on as a talk and how many as a poster. A meeting with none is left out, so it shows as a
     * gap, never as a zero. No actor: counts only, as in listPublic.
     */
    async abstractMix(): Promise<AbstractMix[]> {
      const rows = await db
        .select({
          ...EDITION_COLUMNS,
          oral: sql<number>`(select count(*) from abstract a where a.edition_id = ${schema.edition}.id and a.status = 'accepted' and a.format = 'oral')`.mapWith(
            Number,
          ),
          poster:
            sql<number>`(select count(*) from abstract a where a.edition_id = ${schema.edition}.id and a.status = 'accepted' and a.format = 'poster')`.mapWith(
              Number,
            ),
        })
        .from(schema.edition)
        .where(and(realMeeting, inArray(schema.edition.status, [...PROGRAM_PUBLIC_STATUSES])));
      return rows
        .filter((ed) => abstractsArePublic(ed) && ed.oral + ed.poster > 0)
        .map((ed) => ({
          slug: ed.slug,
          year: ed.year,
          season: ed.season,
          oral: ed.oral,
          poster: ed.poster,
        }));
    },

    /** Meetings announced but not yet scheduled, soonest first: what the public sees before a program exists. */
    async listUpcoming() {
      const rows = await db
        .select()
        .from(schema.edition)
        .where(
          and(
            realMeeting,
            inArray(schema.edition.status, [
              "registration_open",
              "submission_open",
              "review",
              "decisions",
              // The program is out, but the meeting is still ahead: it stays the next meeting until it is complete.
              "scheduled",
            ]),
          ),
        )
        // A meeting with no date yet comes after the dated ones, never first.
        .orderBy(sql`${schema.edition.meetingStartsAt} is null`, schema.edition.meetingStartsAt);
      return rows.map((ed) => ({
        ...publicEditionSummary(ed),
        status: ed.status,
        registration: registrationWindow(ed),
        registrationClosesAt: ed.registrationClosesAt,
        submission: submissionWindow(ed),
        submissionDeadline: ed.submissionDeadline,
        abstractsOut: abstractsArePublic(ed),
      }));
    },

    /**
     * How many meetings passed a date in the span after `from` up to `to` that changes the public pages: the abstracts
     * going public, registration or submission opening or closing, an early price ending, or the meeting starting or
     * ending. Nothing writes when a date arrives, so the cron
     * asks this each minute and purges the stored pages when it is not none (app/lib/meeting-dates.server.ts).
     */
    async countDatesPassed(from: Date, to: Date): Promise<number> {
      const e = schema.edition;
      const reached = (at: SQLWrapper, after = 0) =>
        sql`(${at} > ${from.getTime() - after} and ${at} <= ${to.getTime() - after})`;
      // A deadline holds through its own minute (deadlinePassed, lib/format.ts).
      const passed = (at: SQLWrapper) => reached(at, 60_000);
      const c = schema.registrationCategory;
      const earlyEnded = sql`exists (select 1 from ${c} where ${c.editionId} = ${e}.id and ${c.active} and ${c.earlyAmountCents} is not null and ${passed(c.earlyUntil)})`;
      const [row] = await db
        .select({ meetings: count() })
        .from(e)
        .where(
          and(
            realMeeting,
            or(
              and(eq(e.status, "scheduled"), reached(e.abstractsPublicAt)),
              and(
                eq(e.status, "submission_open"),
                or(reached(e.submissionOpensAt), passed(e.submissionDeadline)),
              ),
              and(
                notInArray(e.status, ["draft", "complete", "archived"]),
                or(
                  reached(e.registrationOpensAt),
                  passed(e.registrationClosesAt),
                  earlyEnded,
                  passed(e.meetingStartsAt),
                  passed(e.meetingEndsAt),
                ),
              ),
            ),
          ),
        );
      return row?.meetings ?? 0;
    },

    // A meeting for a signed-in member's page (submit, register): a Draft meeting is not open to the public, so only
    // its chairs and admins reach it.
    async getForMember(actor: Actor, slug: string) {
      const row = await this.get(slug);
      if (row.status === "draft" && !isChair(actor, row.id)) throw new NotFoundError();
      return row;
    },

    // Public read by slug, used by the author submission routes to resolve a
    // meeting. No actor: it exposes only meeting metadata, not abstracts.
    async get(slug: string) {
      const [row] = await db
        .select(EDITION_COLUMNS)
        .from(schema.edition)
        .where(eq(schema.edition.slug, slug));
      if (!row) throw new NotFoundError();
      return row;
    },
  };
}
