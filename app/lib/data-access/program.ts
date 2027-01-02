import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import {
  type Actor,
  AlreadyExistsError,
  type DB,
  ForbiddenError,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";
import { runBatch, inList } from "@dustinedwards/site-runtime/d1";
import { centralDay } from "../format";
import { clockOf, sessionDay } from "../session-clock";
import { createBranchOfficers } from "./officers";
import { centralMoment, checkSessionTimes } from "./session-times";
import {
  type AbstractSlot,
  programDays,
  PROGRAM_PUBLIC_STATUSES,
  type ProgramBookData,
  type ProgramSchedule,
  type ProgramSessionInput,
  type ProgramSessionPatch,
  type ProgramSessionResolved,
  listEditionSpeakers,
  listEditionSponsors,
  invitationAfter,
  loadPublicProgram,
  loadResolvedProgram,
  type PublicProgram,
} from "./program-model";
import { entryPerson } from "./service";
import { PLATFORM_SETTINGS_ID, resolveSettings } from "./settings";
import { realMeeting } from "./real-only";

// Program sessions. Chair/admin, except getPublicProgram which is public by
// design and returns data only for a meeting at a public stage.
export function createProgramSessions(db: DB) {
  return {
    async listForEdition(actor: Actor, editionId: string): Promise<ProgramSessionResolved[]> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      return loadResolvedProgram(db, editionId);
    },

    async create(actor: Actor, input: ProgramSessionInput) {
      if (!isChair(actor, input.editionId)) throw new ForbiddenError();
      const title = input.title.trim();
      if (!title) throw new ValidationError("Session title is required.");
      const edition = await db.query.edition.findFirst({
        where: eq(schema.edition.id, input.editionId),
      });
      if (!edition) throw new NotFoundError("meeting not found");
      checkSessionTimes(edition, {
        sessionDate: input.sessionDate ?? null,
        startsAt: input.startsAt ?? null,
        endsAt: input.endsAt ?? null,
      });
      // The same session twice (a double click, or a form sent again) is one session.
      const same = await db.query.programSession.findFirst({
        columns: { id: true },
        where: and(
          eq(schema.programSession.editionId, input.editionId),
          sql`lower(${schema.programSession.title}) = ${title.toLowerCase()}`,
          input.startsAt
            ? eq(schema.programSession.startsAt, input.startsAt)
            : isNull(schema.programSession.startsAt),
          input.sessionDate
            ? eq(schema.programSession.sessionDate, input.sessionDate)
            : isNull(schema.programSession.sessionDate),
        ),
      });
      if (same) throw new AlreadyExistsError("That session is already in the program.");
      const last = await db
        .select({ sortOrder: schema.programSession.sortOrder })
        .from(schema.programSession)
        .where(eq(schema.programSession.editionId, input.editionId))
        .orderBy(desc(schema.programSession.sortOrder))
        .limit(1);
      const nextOrder = (last[0]?.sortOrder ?? -1) + 1;
      const moderator = input.moderator?.trim() || null;
      const [created] = await db
        .insert(schema.programSession)
        .values({
          editionId: input.editionId,
          title,
          sessionDate: input.sessionDate ?? null,
          startsAt: input.startsAt ?? null,
          endsAt: input.endsAt ?? null,
          location: input.location?.trim() || null,
          moderator,
          moderatorInvitation: moderator ? input.moderatorInvitation : null,
          moderatorPersonId: await entryPerson(db, input.moderatorEmail, moderator),
          sortOrder: nextOrder,
        })
        .returning();
      return created;
    },

    async update(actor: Actor, sessionId: string, patch: ProgramSessionPatch) {
      const session = await db.query.programSession.findFirst({
        where: eq(schema.programSession.id, sessionId),
      });
      if (!session) throw new NotFoundError();
      if (!isChair(actor, session.editionId)) throw new ForbiddenError();

      const set: Partial<typeof schema.programSession.$inferInsert> = {};
      if (patch.title !== undefined) {
        const t = patch.title.trim();
        if (!t) throw new ValidationError("Session title is required.");
        set.title = t;
      }
      if (patch.sessionDate !== undefined) set.sessionDate = patch.sessionDate;
      if (patch.startsAt !== undefined) set.startsAt = patch.startsAt;
      if (patch.endsAt !== undefined) set.endsAt = patch.endsAt;
      if (patch.location !== undefined) {
        set.location = patch.location?.trim() || null;
      }
      if (patch.moderator !== undefined || patch.moderatorEmail) {
        const name =
          patch.moderator === undefined ? session.moderator : patch.moderator?.trim() || null;
        set.moderatorPersonId = await entryPerson(db, patch.moderatorEmail, name, {
          name: session.moderator,
          personId: session.moderatorPersonId,
        });
      }
      if (patch.moderator !== undefined || patch.moderatorInvitation !== undefined) {
        const { moderator: name, moderatorInvitation: invitation } = session;
        const { moderator = name, moderatorInvitation = invitation } = patch;
        set.moderator = moderator?.trim() || null;
        set.moderatorInvitation = invitationAfter(
          { name, invitation },
          { name: set.moderator, invitation: moderatorInvitation },
        );
      }
      const statements: BatchItem<"sqlite">[] = [];
      if (set.sessionDate !== undefined || set.startsAt !== undefined || set.endsAt !== undefined) {
        const times = { ...session, ...set };
        const edition = await db.query.edition.findFirst({
          where: eq(schema.edition.id, session.editionId),
        });
        if (edition) checkSessionTimes(edition, times);
        // A talk's own time is a clock time on its session's day, so it goes where the session goes.
        const day = sessionDay(times);
        const timed = await db
          .select({ id: schema.programItem.id, startsAt: schema.programItem.startsAt })
          .from(schema.programItem)
          .where(
            and(
              eq(schema.programItem.sessionId, sessionId),
              isNotNull(schema.programItem.startsAt),
            ),
          );
        for (const { id, startsAt } of timed) {
          if (!startsAt) continue;
          const moved = day && centralDay(startsAt) !== day;
          const at = moved ? centralMoment(`${day}T${clockOf(startsAt)}`) : startsAt;
          // The rule a talk's own time is saved under (program-items): inside its session's hours.
          const [from, to] = [times.startsAt?.getTime(), times.endsAt?.getTime()];
          if ((from && at.getTime() < from) || (to && at.getTime() >= to)) {
            throw new ValidationError(
              "A talk in this session is timed outside those hours. Clear or change the talk's time first.",
            );
          }
          if (!moved) continue;
          statements.push(
            db
              .update(schema.programItem)
              .set({ startsAt: at })
              .where(eq(schema.programItem.id, id)),
          );
        }
      }
      if (Object.keys(set).length > 0) {
        statements.push(
          db.update(schema.programSession).set(set).where(eq(schema.programSession.id, sessionId)),
        );
      }
      await runBatch(db, statements);
      return db.query.programSession.findFirst({
        where: eq(schema.programSession.id, sessionId),
      });
    },

    async remove(actor: Actor, sessionId: string) {
      const session = await db.query.programSession.findFirst({
        where: eq(schema.programSession.id, sessionId),
      });
      if (!session) throw new NotFoundError();
      if (!isChair(actor, session.editionId)) throw new ForbiddenError();
      await db.delete(schema.programSession).where(eq(schema.programSession.id, sessionId));
      return { id: sessionId };
    },

    async reorder(actor: Actor, editionId: string, orderedSessionIds: string[]) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const existing = await db
        .select({ id: schema.programSession.id })
        .from(schema.programSession)
        .where(eq(schema.programSession.editionId, editionId));
      const validIds = new Set(existing.map((s) => s.id));
      await runBatch(
        db,
        orderedSessionIds
          .filter((id) => validIds.has(id))
          .map((id, order) =>
            db
              .update(schema.programSession)
              .set({ sortOrder: order })
              .where(eq(schema.programSession.id, id)),
          ),
      );
      return { editionId };
    },

    // Public, not gated. Returns the program only when the meeting is at a public
    // stage; otherwise null so the route can show "coming soon". No confidential
    // or unaccepted content is exposed: items carry only titles, times, and the
    // presenting author.
    async getPublicProgram(editionId: string): Promise<PublicProgram | null> {
      const ed = await db.query.edition.findFirst({
        where: eq(schema.edition.id, editionId),
      });
      if (!ed) return null;
      if (!PROGRAM_PUBLIC_STATUSES.includes(ed.status)) return null;
      // The program, sponsors and speakers side by side rather than one trip after another.
      const [resolved, sponsorRows, speakerRows] = await Promise.all([
        loadPublicProgram(db, editionId),
        listEditionSponsors(db, editionId),
        listEditionSpeakers(db, editionId),
      ]);

      return {
        days: programDays(resolved),
        sponsors: sponsorRows,
        speakers: speakerRows,
      };
    },

    // Slugs of the public meetings that have a built program (at least one session). Read-only; the Trail uses it
    // to link a meeting to its program only when there is one to read. With `slug`, only that meeting is asked about.
    async listSlugsWithProgram(only?: { slug: string }): Promise<string[]> {
      const rows = await db
        .selectDistinct({ slug: schema.edition.slug })
        .from(schema.programSession)
        .innerJoin(schema.edition, eq(schema.edition.id, schema.programSession.editionId))
        .where(
          and(
            realMeeting,
            inArray(schema.edition.status, PROGRAM_PUBLIC_STATUSES),
            only ? eq(schema.edition.slug, only.slug) : undefined,
          ),
        );
      return rows.map((r) => r.slug);
    },

    async getScheduleForEdition(actor: Actor, editionId: string): Promise<ProgramSchedule> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const [ed, resolved] = await Promise.all([
        db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) }),
        loadResolvedProgram(db, editionId),
      ]);
      if (!ed) throw new NotFoundError("meeting not found");
      return {
        days: programDays(resolved),
        meetingStartsAt: ed.meetingStartsAt,
        meetingEndsAt: ed.meetingEndsAt,
      };
    },

    // Add a session that runs concurrently with an existing one: same day and
    // time window, a different room, so the two form a parallel-track slot.
    // Concurrency stays derived from the copied time window, never stored.
    async addConcurrentSession(
      actor: Actor,
      input: { sessionId: string; title: string; location?: string | null },
    ) {
      const source = await db.query.programSession.findFirst({
        where: eq(schema.programSession.id, input.sessionId),
      });
      if (!source) throw new NotFoundError("session not found");
      if (!isChair(actor, source.editionId)) throw new ForbiddenError();
      if (!source.startsAt || !source.endsAt) {
        throw new ValidationError("Give the session its start and end first.");
      }
      const { editionId, sessionDate, startsAt, endsAt } = source;
      return this.create(actor, { ...input, editionId, sessionDate, startsAt, endsAt });
    },
  };
}

export function createProgram(db: DB) {
  return {
    // Public, not gated: the slot of each abstract on a meeting's published program, keyed by abstract id. Only a
    // meeting at a public program stage and only an accepted abstract, so nothing shows before the chair publishes the
    // program; the first item wins when an abstract is placed twice.
    async slotsFor(abstractIds: readonly string[]): Promise<Map<string, AbstractSlot>> {
      const slots = new Map<string, AbstractSlot>();
      const ids = [...new Set(abstractIds)];
      if (ids.length === 0) return slots;
      const rows = await db
        .select({
          abstractId: schema.programItem.abstractId,
          kind: schema.programItem.kind,
          itemStartsAt: schema.programItem.startsAt,
          sessionTitle: schema.programSession.title,
          sessionDate: schema.programSession.sessionDate,
          startsAt: schema.programSession.startsAt,
          endsAt: schema.programSession.endsAt,
          location: schema.programSession.location,
          editionSlug: schema.edition.slug,
          editionName: schema.edition.name,
          venueName: schema.edition.venueName,
          city: schema.edition.city,
        })
        .from(schema.programItem)
        .innerJoin(
          schema.programSession,
          eq(schema.programSession.id, schema.programItem.sessionId),
        )
        .innerJoin(schema.edition, eq(schema.edition.id, schema.programSession.editionId))
        .innerJoin(schema.abstract, eq(schema.abstract.id, schema.programItem.abstractId))
        .where(
          and(
            inList(schema.programItem.abstractId, ids),
            eq(schema.abstract.status, "accepted"),
            inArray(schema.edition.status, PROGRAM_PUBLIC_STATUSES),
          ),
        )
        .orderBy(schema.programSession.sortOrder, schema.programItem.sortOrder);
      for (const row of rows) {
        if (!row.abstractId || slots.has(row.abstractId)) continue;
        const startsAt = row.itemStartsAt ?? row.startsAt;
        slots.set(row.abstractId, {
          editionSlug: row.editionSlug,
          sessionTitle: row.sessionTitle,
          kind: row.kind,
          day: sessionDay({ sessionDate: row.sessionDate, startsAt }),
          startsAt,
          endsAt: row.endsAt,
          ownTime: row.itemStartsAt !== null,
          location: row.location,
          meeting: { name: row.editionName, venueName: row.venueName, city: row.city },
        });
      }
      return slots;
    },

    async getProgramData(actor: Actor, editionId: string): Promise<ProgramBookData> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const [ed, settingsRow, resolved, speakers, sponsors, { officers }] = await Promise.all([
        db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) }),
        db.query.platformSettings.findFirst({
          where: eq(schema.platformSettings.id, PLATFORM_SETTINGS_ID),
        }),
        loadPublicProgram(db, editionId),
        listEditionSpeakers(db, editionId),
        listEditionSponsors(db, editionId),
        createBranchOfficers(db).getPage(),
      ]);
      if (!ed) throw new NotFoundError("meeting not found");
      const identity = settingsRow ? resolveSettings(settingsRow) : null;

      return {
        meeting: {
          name: ed.name,
          meetingStartsAt: ed.meetingStartsAt,
          meetingEndsAt: ed.meetingEndsAt,
          venueName: ed.venueName,
          city: ed.city,
          orgName: identity?.orgName ?? "",
          orgFullName: identity?.orgFullName ?? "",
          shortName: identity?.shortName ?? "",
        },
        officers: officers.map(({ role, name, affiliation, email }) => ({
          role,
          name,
          affiliation,
          email,
        })),
        days: programDays(resolved),
        speakers,
        sponsors,
      };
    },
  };
}
