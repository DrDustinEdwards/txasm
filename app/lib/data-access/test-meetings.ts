import { and, count, desc, eq, notExists, notInArray, sql } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { safeEqual } from "@dustinedwards/site-runtime/compare";
import { base64url } from "@dustinedwards/site-runtime/encoding";
import * as schema from "../../db/schema";
import { EDITION_YEAR_MAX, meetingSlug, SEASONS, type Season } from "../vocab";
import {
  type Actor,
  type DB,
  ForbiddenError,
  isAdmin,
  isChair,
  NotFoundError,
  runsRegistrations,
  ValidationError,
} from "./core";
import { realMeeting } from "./real-only";
import { centralMoment } from "./session-times";
import { centralDay } from "../format";
import { testCookieValue } from "../test-meeting-access";

// Test meetings (docs/test-meeting.md): a meeting an admin marks as a rehearsal, reachable only by a private link and by
// the people who run it. This module is the one place that knows the rules: who may open one, how its link is made and
// renewed, when the mark may be set, how one is created with example settings, and how one is deleted.

const dayMs = 86_400_000;

/** How a request names a meeting: the route's own parameter. Exactly one is read, in this order. */
export interface MeetingRef {
  slug?: string;
  editionId?: string;
  abstractId?: string;
  registrationId?: string;
  assignmentId?: string;
  document?: string;
}

/** 128 random bits as 22 URL-safe characters. */
export function newTestToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(16)));
}

/** The seat (season and year) a new test meeting takes: the highest year no meeting holds, so no real meeting is ever shut out. */
export function freeSeat(taken: ReadonlyArray<{ season: string; year: number }>): {
  season: Season;
  year: number;
} {
  const held = new Set(taken.map((t) => `${t.season}-${t.year}`));
  for (let year = EDITION_YEAR_MAX; ; year -= 1) {
    for (const season of [...SEASONS].reverse()) {
      if (!held.has(`${season}-${year}`)) return { season, year };
    }
  }
}

export function createTestMeetings(db: DB) {
  const edition = async (editionId: string) => {
    const row = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
    if (!row) throw new NotFoundError();
    return row;
  };

  // What a meeting holds that a test meeting's mark or deletion has to count.
  const counts = async (editionId: string) => {
    const one = async (
      table: typeof schema.registration | typeof schema.payment | typeof schema.abstract,
    ) => {
      const [row] = await db
        .select({ n: count() })
        .from(table)
        .where(eq(table.editionId, editionId));
      return row?.n ?? 0;
    };
    const [registrations, payments, abstracts, fees] = await Promise.all([
      one(schema.registration),
      one(schema.payment),
      one(schema.abstract),
      db
        .select({ n: count() })
        .from(schema.registrationCategory)
        .where(eq(schema.registrationCategory.editionId, editionId))
        .then((rows) => rows[0]?.n ?? 0),
    ]);
    return { registrations, payments, abstracts, fees };
  };

  const adminOnly = (actor: Actor) => {
    if (!isAdmin(actor)) throw new ForbiddenError();
  };

  return {
    /**
     * The meeting a request is about, from the route's own parameter, with no actor: the guard asks it of every request
     * under a meeting. Null when the parameter names nothing (the route answers its own 404).
     */
    async find(ref: MeetingRef) {
      const columns = {
        id: schema.edition.id,
        slug: schema.edition.slug,
        name: schema.edition.name,
        isTest: schema.edition.isTest,
      };
      if (ref.slug) {
        return (
          (
            await db.select(columns).from(schema.edition).where(eq(schema.edition.slug, ref.slug))
          )[0] ?? null
        );
      }
      if (ref.editionId) {
        return (
          (
            await db
              .select(columns)
              .from(schema.edition)
              .where(eq(schema.edition.id, ref.editionId))
          )[0] ?? null
        );
      }
      const of = (table: { id: unknown; editionId: unknown }, id: string) =>
        db
          .select(columns)
          .from(schema.edition)
          .where(sql`${schema.edition.id} = (select edition_id from ${table} where id = ${id})`)
          .then((rows) => rows[0] ?? null);
      if (ref.abstractId) return of(schema.abstract, ref.abstractId);
      if (ref.registrationId) return of(schema.registration, ref.registrationId);
      if (ref.document) {
        const [row] = await db
          .select(columns)
          .from(schema.edition)
          .innerJoin(schema.document, eq(schema.document.editionId, schema.edition.id))
          .where(eq(schema.document.slug, ref.document));
        return row ?? null;
      }
      if (ref.assignmentId) {
        return (
          (await of(schema.reviewAssignment, ref.assignmentId)) ??
          (await of(schema.judgeAssignment, ref.assignmentId))
        );
      }
      return null;
    },

    /** True when the cookie a visitor presented is the digest of this meeting's current link token. Constant time; an unset token admits nobody. */
    async admits(editionId: string, presented: string | null | undefined): Promise<boolean> {
      if (!presented) return false;
      const [row] = await db
        .select({ token: schema.edition.testToken })
        .from(schema.edition)
        .where(and(eq(schema.edition.id, editionId), eq(schema.edition.isTest, true)));
      return row?.token ? safeEqual(presented, await testCookieValue(row.token)) : false;
    },

    /**
     * Whether the actor enters this meeting without its link: an admin, anyone given a role in it (a reviewer or judge
     * is sent to their work by email, with no link), or an officer given Meetings or Registrations.
     */
    mayEnter(actor: Actor, editionId: string): boolean {
      return (
        isAdmin(actor) ||
        actor.grants.some((g) => g.editionId === editionId) ||
        (actor.areas ?? []).some((area) => area === "meetings" || area === "registrations")
      );
    },

    /** The meeting a link names, when its token is the current one. The link route reads it and sets the cookie. */
    async openLink(slug: string, token: string) {
      const row = await db.query.edition.findFirst({
        where: and(eq(schema.edition.slug, slug), eq(schema.edition.isTest, true)),
      });
      if (!row?.testToken || !(await safeEqual(token, row.testToken))) return null;
      return { id: row.id, slug: row.slug };
    },

    /** The private link's token, to show with its Copy button: for the meeting's chairs, who invite its testers. */
    async tokenFor(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const row = await edition(editionId);
      return row.isTest ? row.testToken : null;
    },

    /** Admin only: a new token, so the old link and every cookie made from it stop working at once. */
    async renewToken(actor: Actor, editionId: string) {
      adminOnly(actor);
      const row = await edition(editionId);
      if (!row.isTest) throw new ValidationError("Only a test meeting has a private link.");
      const token = newTestToken();
      await db
        .update(schema.edition)
        .set({ testToken: token })
        .where(eq(schema.edition.id, editionId));
      return token;
    },

    counts,

    /**
     * A completed Test Payment of a test meeting, for the admin tools that simulate a refund, a dispute or a reversal on
     * it. Refused for anything else: a real meeting's payment, and a payment that took real money in a test meeting
     * (a fee marked Real Payment), whose refunds belong to the live provider.
     */
    async simulable(actor: Actor, editionId: string, paymentId: string) {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      const row = await db.query.payment.findFirst({
        where: and(eq(schema.payment.id, paymentId), eq(schema.payment.editionId, editionId)),
      });
      if (!row) throw new NotFoundError();
      if (!(await edition(editionId)).isTest || !row.pretend) {
        throw new ValidationError("Only a Test Payment in a test meeting can be simulated.");
      }
      if (row.status !== "completed" || !row.providerCaptureId) {
        throw new ValidationError(
          "Only a completed payment can be refunded, disputed, or reversed.",
        );
      }
      return row;
    },

    /**
     * Admin only: marks a meeting as a test meeting. Only while it holds no registration, payment or abstract, so a real
     * meeting with data can never become one; and never undone, so a test meeting can never become real.
     */
    async mark(actor: Actor, editionId: string) {
      adminOnly(actor);
      const row = await edition(editionId);
      if (row.isTest) return row;
      const held = await counts(editionId);
      if (held.registrations + held.payments + held.abstracts > 0) {
        throw new ValidationError(
          "This meeting has registrations, payments, or abstracts, so it cannot become a test meeting.",
        );
      }
      const token = newTestToken();
      // The same statement checks again that the meeting is still empty, so a registration made in between wins.
      const [done] = await db
        .update(schema.edition)
        .set({ isTest: true, testToken: token })
        .where(
          and(
            eq(schema.edition.id, editionId),
            eq(schema.edition.isTest, false),
            sql`not exists (select 1 from registration where edition_id = ${editionId})`,
            sql`not exists (select 1 from payment where edition_id = ${editionId})`,
            sql`not exists (select 1 from abstract where edition_id = ${editionId})`,
          ),
        )
        .returning({ id: schema.edition.id });
      if (!done)
        throw new ValidationError("This meeting changed while it was being marked. Try again.");
      return edition(editionId);
    },

    /**
     * Admin only: a new test meeting with example settings copied from the latest real meeting that has fees (fees,
     * topics, rubric, word limit, place), a Real Payment fee, dates ahead, and a name taken from the platform settings.
     */
    async create(actor: Actor, now = new Date()) {
      adminOnly(actor);
      const [settings] = await db.select().from(schema.platformSettings).limit(1);
      const taken = await db
        .select({ season: schema.edition.season, year: schema.edition.year })
        .from(schema.edition);
      const seat = freeSeat(taken);
      const [source] = await db
        .select()
        .from(schema.edition)
        .where(realMeeting)
        .orderBy(
          // A meeting still being set up has nothing to copy yet.
          sql`not exists (select 1 from registration_category c where c.edition_id = ${schema.edition.id})`,
          desc(schema.edition.year),
          desc(schema.edition.createdAt),
        )
        .limit(1);
      const id = crypto.randomUUID();
      // Dates as a person would type them: a day that many days off, at a Central clock time (a deadline at 11:59 PM).
      const at = (days: number, clock: string) =>
        centralMoment(`${centralDay(new Date(now.getTime() + days * dayMs))}T${clock}`);
      const brand = settings?.shortName?.trim() || settings?.orgName?.trim() || "";
      const fees = source
        ? await db
            .select()
            .from(schema.registrationCategory)
            .where(eq(schema.registrationCategory.editionId, source.id))
        : [];
      // Topics and the rubric come from the latest real meeting that has them: the one with fees may have neither yet.
      const latestWith = (table: "abstract_category" | "rubric_criterion") =>
        sql`(select e.id from edition e where e.is_test = 0 and exists
          (select 1 from ${sql.identifier(table)} t where t.edition_id = e.id)
          order by e.year desc, e.created_at desc limit 1)`;
      const [topics, rubric] = await Promise.all([
        db
          .select()
          .from(schema.abstractCategory)
          .where(eq(schema.abstractCategory.editionId, latestWith("abstract_category"))),
        db
          .select()
          .from(schema.rubricCriterion)
          .where(eq(schema.rubricCriterion.editionId, latestWith("rubric_criterion"))),
      ]);
      const token = newTestToken();
      await db.batch([
        db.insert(schema.edition).values({
          id,
          slug: `test-${meetingSlug(seat.season, seat.year)}`,
          name: brand ? `${brand} Test Meeting` : "Test Meeting",
          season: seat.season,
          year: seat.year,
          status: "submission_open",
          registrationOpensAt: at(-1, "00:00"),
          registrationClosesAt: at(60, "23:59"),
          submissionOpensAt: at(-1, "00:00"),
          submissionDeadline: at(30, "23:59"),
          reviewDeadline: at(45, "23:59"),
          meetingStartsAt: at(90, "08:00"),
          meetingEndsAt: at(91, "17:00"),
          venueName: source?.venueName ?? null,
          venueAddress: source?.venueAddress ?? null,
          city: source?.city ?? null,
          abstractWordLimit: source?.abstractWordLimit ?? null,
          paymentInstructions: source?.paymentInstructions ?? null,
          isTest: true,
          testToken: token,
        }),
        // The Real Payment fee is the one fee here that takes money.
        db.insert(schema.registrationCategory).values({
          editionId: id,
          kind: "attendance",
          label: REAL_PAYMENT_FEE.label,
          description: REAL_PAYMENT_FEE.description,
          amountCents: REAL_PAYMENT_FEE.amountCents,
          sortOrder: 1000,
          realPayment: true,
        }),
        ...fees.map((fee) =>
          db.insert(schema.registrationCategory).values({
            editionId: id,
            kind: fee.kind,
            label: fee.label,
            description: fee.description,
            amountCents: fee.amountCents,
            earlyAmountCents: fee.earlyAmountCents,
            earlyUntil: fee.earlyUntil && at(30, "23:59"),
            capacity: fee.capacity,
            currency: fee.currency,
            sortOrder: fee.sortOrder,
            active: fee.active,
          }),
        ),
        ...topics.map((topic) =>
          db
            .insert(schema.abstractCategory)
            .values({ editionId: id, name: topic.name, sortOrder: topic.sortOrder }),
        ),
        ...rubric.map((criterion) =>
          db.insert(schema.rubricCriterion).values({
            editionId: id,
            label: criterion.label,
            description: criterion.description,
            scaleMin: criterion.scaleMin,
            scaleMax: criterion.scaleMax,
            weight: criterion.weight,
            sortOrder: criterion.sortOrder,
            active: criterion.active,
          }),
        ),
      ]);
      return edition(id);
    },

    /** Admin only: removes a test meeting and everything in it. A real meeting is refused here, whatever the caller checked. */
    async remove(actor: Actor, editionId: string) {
      adminOnly(actor);
      const row = await edition(editionId);
      if (!row.isTest) throw new ValidationError("Only a test meeting can be deleted.");
      // A test meeting's Real Payment fee takes real money. Its payment, refund and dispute rows are the society's
      // record of that money and would go with the meeting, so such a meeting stays.
      const tookMoney = db
        .select({ id: schema.payment.id })
        .from(schema.payment)
        .where(
          and(
            eq(schema.payment.editionId, editionId),
            eq(schema.payment.pretend, false),
            notInArray(schema.payment.status, ["created", "failed"]),
          ),
        );
      if ((await tookMoney.limit(1)).length > 0)
        throw new ValidationError(
          "This test meeting took a real payment, so it is kept with its payment records.",
        );
      const held = await counts(editionId);
      // Most rows go with the meeting by the database's own cascade. Three tables keep a row when its meeting is deleted
      // (a real meeting's book or award outlives it), which would turn a test row into a real-looking one, so a test
      // meeting's are deleted here, in the same batch as the meeting.
      const files = await db
        .select({ r2Key: schema.document.r2Key, source: schema.document.source })
        .from(schema.document)
        .where(eq(schema.document.editionId, editionId));
      // Each statement carries the test-meeting condition itself, as the meeting's own delete does, so none of them can
      // touch a real meeting's rows whatever was checked above.
      const ofThis = (column: AnySQLiteColumn) =>
        and(
          eq(column, editionId),
          sql`exists (select 1 from edition where id = ${editionId} and is_test = 1)`,
          notExists(tookMoney),
        );
      const [, , , gone] = await db.batch([
        db.delete(schema.document).where(ofThis(schema.document.editionId)),
        db.delete(schema.awardRecipient).where(ofThis(schema.awardRecipient.editionId)),
        db.delete(schema.membership).where(ofThis(schema.membership.editionId)),
        db
          .delete(schema.edition)
          .where(
            and(
              eq(schema.edition.id, editionId),
              eq(schema.edition.isTest, true),
              notExists(tookMoney),
            ),
          )
          .returning({ id: schema.edition.id }),
      ]);
      if (gone.length === 0) throw new NotFoundError();
      // The stored files of its documents, for the caller to delete from storage.
      return { ...held, files: files.flatMap((f) => (f.r2Key ? [{ ...f, r2Key: f.r2Key }] : [])) };
    },

    /** The ids of every test meeting. The admin shell reads it, for a person already let into the admin area, to label their pages. */
    async ids() {
      const rows = await db
        .select({ id: schema.edition.id })
        .from(schema.edition)
        .where(eq(schema.edition.isTest, true));
      return rows.map((r) => r.id);
    },
  };
}

/** The fee a new test meeting carries that really charges, so the live payment path can be tried for a dollar. */
export const REAL_PAYMENT_FEE = {
  label: "Real Payment Test",
  description: "For testing online payment. Not a real registration.",
  amountCents: 100,
} as const;
