import { and, count, eq, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { dueCentsOf, owedBackCentsOf } from "../registration-money";
import { realMeeting } from "./real-only";
import { refundFlags } from "./registration-refund-flags";
import { pastRefundDeadline } from "./registration-save";
import {
  type Actor,
  type DB,
  can,
  ForbiddenError,
  isChair,
  isChairAnywhere,
  isOfficer,
  isAdmin,
  readsMeeting,
  runsRegistrations,
} from "./core";

/** The stages in which a meeting is being planned or run: after these it is finished and nothing waits on anyone. */
export const FINISHED_STAGES = ["complete", "archived"] as const;
/** The stages in which reviewing and deciding go on, so an abstract without a reviewer or a decision is work waiting. */
const REVIEW_STAGES = ["review", "decisions"] as const;

/** What waits on someone in one meeting; a count is left out of the row (zero) when the person may not act on it. */
export interface MeetingAttention {
  editionId: string;
  editionName: string;
  /** Active registrations that still owe money. */
  balanceDue: number;
  /** Registrations owed money back: canceled after paying, charged twice, or paid past the price. */
  refundsDue: number;
  /** Submitted abstracts nobody is assigned to review. */
  noReviewer: number;
  /** Reviews past their due date and not sent. */
  reviewsOverdue: number;
  /** Submitted abstracts with no decision recorded. */
  undecided: number;
  /** Program items whose abstract was withdrawn or is not accepted any more: a slot to fill or remove. */
  freedSlots: number;
}

export interface HomeAttention {
  /** One row per unfinished meeting that has something waiting, in the order the meetings are listed. */
  meetings: MeetingAttention[];
  /** Contact messages nobody has marked handled; null when the person may not read messages. */
  messagesWaiting: number | null;
}

/** The figures a meeting's overview shows besides the registrations (those come from the registrations list). */
export interface MeetingFigures {
  abstracts: { status: string; count: number }[];
  reviews: { sent: number; assigned: number };
}

/** How many of each thing a meeting needs before it can run: the overview's setup checklist. */
export interface MeetingSetup {
  fees: number;
  topics: number;
  reviewers: number;
  judges: number;
  rubric: number;
}

const num = (value: unknown) => Number(value ?? 0);

/**
 * What needs a person's attention, counted in a fixed number of reads however many meetings are open: the home page's
 * list, and the figures on a meeting's overview. Each count is worked out only for the meetings the person may act on
 * (a chair's meetings, the registrations an officer runs), so no row names something they could not open.
 */
export function createAttention(db: DB) {
  return {
    async home(actor: Actor, now: Date = new Date()): Promise<HomeAttention> {
      if (!isAdmin(actor) && !isOfficer(actor) && !isChairAnywhere(actor)) {
        throw new ForbiddenError();
      }
      const open = (
        await db
          .select({
            id: schema.edition.id,
            name: schema.edition.name,
            status: schema.edition.status,
          })
          .from(schema.edition)
          // A test meeting's figures are its own, on its own pages (docs/test-meeting.md), never the Home page's.
          .where(and(notInArray(schema.edition.status, [...FINISHED_STAGES]), realMeeting))
          .orderBy(sql`${schema.edition.meetingStartsAt} IS NULL`, schema.edition.meetingStartsAt)
      ).filter((e) => runsRegistrations(actor, e.id) || isChair(actor, e.id));
      const rows = new Map<string, MeetingAttention>(
        open.map((e) => [
          e.id,
          {
            editionId: e.id,
            editionName: e.name,
            balanceDue: 0,
            refundsDue: 0,
            noReviewer: 0,
            reviewsOverdue: 0,
            undecided: 0,
            freedSlots: 0,
          },
        ]),
      );
      const money = open.filter((e) => runsRegistrations(actor, e.id)).map((e) => e.id);
      const chairs = open.filter((e) => isChair(actor, e.id)).map((e) => e.id);
      const reviewing = new Set(
        open
          .filter((e) => (REVIEW_STAGES as readonly string[]).includes(e.status))
          .map((e) => e.id),
      );

      // Reviewing and deciding go on in two stages; before them nothing is waiting, after them nothing is open.
      const reviewIds = open
        .filter((e) => chairs.includes(e.id) && reviewing.has(e.id))
        .map((e) => e.id);
      // Everything after the open meetings is read in one wave.
      const [regs, flags, abstracts, overdue, freed, waiting] = await Promise.all([
        money.length > 0
          ? db
              .select({
                id: schema.registration.id,
                editionId: schema.registration.editionId,
                status: schema.registration.status,
                paymentStatus: schema.registration.paymentStatus,
                totalCents: schema.registration.totalCents,
                balanceCents: schema.registration.balanceCents,
                noRefundAfter: schema.registration.noRefundAfter,
                canceledAt: schema.registration.canceledAt,
              })
              .from(schema.registration)
              .where(inList(schema.registration.editionId, money))
          : [],
        money.length > 0 ? refundFlags(db, money) : null,
        reviewIds.length > 0
          ? db
              .select({
                editionId: schema.abstract.editionId,
                noReviewer: sql<number>`sum(case when abstract.status not in ('accepted', 'rejected') and not exists (select 1 from review_assignment ra where ra.abstract_id = abstract.id) then 1 else 0 end)`,
                undecided: sql<number>`sum(case when not exists (select 1 from decision d where d.abstract_id = abstract.id) then 1 else 0 end)`,
              })
              .from(schema.abstract)
              .where(
                and(
                  inList(schema.abstract.editionId, reviewIds),
                  notInArray(schema.abstract.status, ["draft", "withdrawn"]),
                ),
              )
              .groupBy(schema.abstract.editionId)
          : [],
        reviewIds.length > 0
          ? db
              .select({ editionId: schema.reviewAssignment.editionId, n: count() })
              .from(schema.reviewAssignment)
              .innerJoin(schema.edition, eq(schema.edition.id, schema.reviewAssignment.editionId))
              .innerJoin(
                schema.abstract,
                eq(schema.abstract.id, schema.reviewAssignment.abstractId),
              )
              .leftJoin(schema.review, eq(schema.review.assignmentId, schema.reviewAssignment.id))
              .where(
                and(
                  inList(schema.reviewAssignment.editionId, reviewIds),
                  inArray(schema.abstract.status, ["submitted", "under_review"]),
                  or(isNull(schema.review.status), ne(schema.review.status, "submitted")),
                  sql`coalesce(${schema.reviewAssignment.dueAt}, ${schema.edition.reviewDeadline}) < ${now.getTime()}`,
                ),
              )
              .groupBy(schema.reviewAssignment.editionId)
          : [],
        chairs.length > 0
          ? db
              .select({ editionId: schema.programSession.editionId, n: count() })
              .from(schema.programItem)
              .innerJoin(
                schema.programSession,
                eq(schema.programSession.id, schema.programItem.sessionId),
              )
              .innerJoin(schema.abstract, eq(schema.abstract.id, schema.programItem.abstractId))
              .where(
                and(
                  inList(schema.programSession.editionId, chairs),
                  ne(schema.abstract.status, "accepted"),
                ),
              )
              .groupBy(schema.programSession.editionId)
          : [],
        can(actor, "messages")
          ? db
              .select({ n: count() })
              .from(schema.contactMessage)
              .where(isNull(schema.contactMessage.handledAt))
          : null,
      ]);
      if (flags) {
        const { orphaned, paidTwice } = flags;
        for (const row of regs) {
          const into = rows.get(row.editionId);
          if (!into) continue;
          const active = row.status === "active";
          if (active && dueCentsOf(row) > 0) into.balanceDue += 1;
          // The Registrations page's rule (listForEdition): owed back after a change, paid and canceled inside the
          // refund period, a payment that landed on a canceled row, or a second capture.
          const owed =
            ((active || row.paymentStatus === "paid") && owedBackCentsOf(row) > 0) ||
            (!active &&
              (orphaned.has(row.id) ||
                (row.paymentStatus === "paid" && !pastRefundDeadline(row)))) ||
            paidTwice.has(row.id);
          if (owed) into.refundsDue += 1;
        }
      }
      for (const row of abstracts) {
        const into = rows.get(row.editionId);
        if (!into) continue;
        into.noReviewer = num(row.noReviewer);
        into.undecided = num(row.undecided);
      }
      for (const row of overdue) {
        const into = rows.get(row.editionId);
        if (into) into.reviewsOverdue = row.n;
      }
      for (const row of freed) {
        const into = rows.get(row.editionId);
        if (into) into.freedSlots = row.n;
      }
      const messagesWaiting = waiting ? (waiting[0]?.n ?? 0) : null;

      return {
        meetings: [...rows.values()].filter(
          (m) =>
            m.balanceDue +
              m.refundsDue +
              m.noReviewer +
              m.reviewsOverdue +
              m.undecided +
              m.freedSlots >
            0,
        ),
        messagesWaiting,
      };
    },

    /** When each of a meeting's abstracts was submitted (a withdrawn one left out), oldest first: the overview's chart. */
    async submissionTimes(actor: Actor, editionId: string): Promise<number[]> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const rows = await db
        .select({ at: schema.abstract.submittedAt })
        .from(schema.abstract)
        .where(
          and(
            eq(schema.abstract.editionId, editionId),
            isNull(schema.abstract.withdrawnAt),
            sql`${schema.abstract.submittedAt} is not null`,
          ),
        )
        .orderBy(schema.abstract.submittedAt);
      return rows.flatMap((row) => (row.at ? [row.at.getTime()] : []));
    },

    /** How much of a meeting's setup exists, for whoever may read the meeting: the overview's checklist. One read. */
    async setup(actor: Actor, editionId: string): Promise<MeetingSetup> {
      if (!readsMeeting(actor, editionId)) throw new ForbiddenError();
      const of = (table: { editionId: AnySQLiteColumn }) => eq(table.editionId, editionId);
      const granted = (role: "reviewer" | "judge") =>
        db
          .select({ n: count() })
          .from(schema.roleGrant)
          .where(
            and(
              of(schema.roleGrant),
              eq(schema.roleGrant.role, role),
              eq(schema.roleGrant.status, "active"),
            ),
          );
      const [fees, topics, reviewers, judges, rubric] = await db.batch([
        db
          .select({ n: count() })
          .from(schema.registrationCategory)
          .where(of(schema.registrationCategory)),
        db.select({ n: count() }).from(schema.abstractCategory).where(of(schema.abstractCategory)),
        granted("reviewer"),
        granted("judge"),
        db.select({ n: count() }).from(schema.judgingItem).where(of(schema.judgingItem)),
      ]);
      return {
        fees: num(fees[0]?.n),
        topics: num(topics[0]?.n),
        reviewers: num(reviewers[0]?.n),
        judges: num(judges[0]?.n),
        rubric: num(rubric[0]?.n),
      };
    },

    /** Abstracts by state and reviews sent of assigned, for a meeting's chair (an admin included). */
    async meetingFigures(actor: Actor, editionId: string): Promise<MeetingFigures> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const byStatus = await db
        .select({ status: schema.abstract.status, n: count() })
        .from(schema.abstract)
        .where(eq(schema.abstract.editionId, editionId))
        .groupBy(schema.abstract.status);
      const [assigned] = await db
        .select({ n: count() })
        .from(schema.reviewAssignment)
        .where(eq(schema.reviewAssignment.editionId, editionId));
      const [sent] = await db
        .select({ n: count() })
        .from(schema.review)
        .where(and(eq(schema.review.editionId, editionId), eq(schema.review.status, "submitted")));
      return {
        abstracts: byStatus.map((row) => ({ status: row.status, count: row.n })),
        reviews: { sent: sent?.n ?? 0, assigned: assigned?.n ?? 0 },
      };
    },
  };
}
