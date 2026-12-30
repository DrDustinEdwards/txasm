import { and, desc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { sessionDay } from "../session-clock";
import type { AbstractFormat, ProgramItemKind } from "../vocab";
import { centralMoment } from "./session-times";
import {
  type Actor,
  AlreadyExistsError,
  type DB,
  ForbiddenError,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";
import { runBatch } from "@dustinedwards/site-runtime/d1";
import {
  acceptedAbstractsInBookOrder,
  assertKind,
  type ProgramAbstractOption,
  type ProgramItemPatch,
  publishedBookCodes,
} from "./program-model";

async function chairSession(db: DB, actor: Actor, sessionId: string) {
  const session = await db.query.programSession.findFirst({
    where: eq(schema.programSession.id, sessionId),
  });
  if (!session) throw new NotFoundError("session not found");
  if (!isChair(actor, session.editionId)) throw new ForbiddenError();
  return session;
}

async function chairItem(db: DB, actor: Actor, itemId: string) {
  const item = await db.query.programItem.findFirst({
    where: eq(schema.programItem.id, itemId),
  });
  if (!item) throw new NotFoundError();
  return { item, session: await chairSession(db, actor, item.sessionId) };
}

// A talk is an oral presentation and a poster is a poster: the kind of an abstract's item follows what was decided.
// Without a kind, a poster is a Poster and anything else a Talk.
async function abstractKind(
  db: DB,
  abs: { id: string; format: AbstractFormat | null },
  wanted?: string,
): Promise<ProgramItemKind> {
  const decided = await db.query.decision.findFirst({
    columns: { presentationType: true },
    where: eq(schema.decision.abstractId, abs.id),
  });
  const format = decided?.presentationType ?? abs.format;
  const kind = assertKind(wanted ?? (format === "poster" ? "poster" : "talk"));
  // An abstract is a presentation: a talk of some kind or a poster, never a meal or a break.
  if (!["talk", "poster", "keynote", "award", "panel"].includes(kind)) {
    throw new ValidationError("An abstract is a Talk or a Poster.");
  }
  if (kind === "talk" && format === "poster") {
    throw new ValidationError("That abstract was accepted as a poster. Make it a Poster.");
  }
  if (kind === "poster" && format === "oral") {
    throw new ValidationError("That abstract was accepted as an oral talk. Make it a Talk.");
  }
  return kind;
}

async function nextSortOrder(db: DB, sessionId: string) {
  const last = await db
    .select({ sortOrder: schema.programItem.sortOrder })
    .from(schema.programItem)
    .where(eq(schema.programItem.sessionId, sessionId))
    .orderBy(desc(schema.programItem.sortOrder))
    .limit(1);
  return (last[0]?.sortOrder ?? -1) + 1;
}

export function createProgramItems(db: DB) {
  return {
    async listUnplacedAbstracts(actor: Actor, editionId: string): Promise<ProgramAbstractOption[]> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      // Three reads of the meeting, side by side rather than one trip after another.
      const [ordered, codes, placed] = await Promise.all([
        acceptedAbstractsInBookOrder(db, editionId),
        publishedBookCodes(db, editionId),
        db
          .select({ abstractId: schema.programItem.abstractId })
          .from(schema.programItem)
          .innerJoin(
            schema.programSession,
            eq(schema.programItem.sessionId, schema.programSession.id),
          )
          .where(eq(schema.programSession.editionId, editionId)),
      ]);
      if (ordered.length === 0) return [];
      const placedSet = new Set(
        placed.map((p) => p.abstractId).filter((x): x is string => x !== null),
      );
      return ordered
        .filter((n) => !placedSet.has(n.abstractId))
        .map((n) => ({
          abstractId: n.abstractId,
          code: codes.get(n.abstractId) ?? null,
          title: n.title,
          presentingAuthorName: n.presentingAuthorName,
          format: n.format,
        }));
    },

    async addAbstract(
      actor: Actor,
      input: { sessionId: string; abstractId: string; kind?: ProgramItemKind },
    ) {
      const session = await chairSession(db, actor, input.sessionId);
      const abs = await db.query.abstract.findFirst({
        where: eq(schema.abstract.id, input.abstractId),
      });
      if (!abs) throw new NotFoundError("abstract not found");
      if (abs.editionId !== session.editionId) {
        throw new ValidationError("That abstract belongs to a different meeting.");
      }
      if (abs.status !== "accepted") {
        throw new ValidationError("Only accepted abstracts can be added to the program.");
      }
      const kind = await abstractKind(db, abs, input.kind);

      // One placement per abstract across the edition. The picker only offers
      // unplaced abstracts, so this guards direct calls and races.
      const existing = await db
        .select({ id: schema.programItem.id })
        .from(schema.programItem)
        .innerJoin(
          schema.programSession,
          eq(schema.programItem.sessionId, schema.programSession.id),
        )
        .where(
          and(
            eq(schema.programSession.editionId, session.editionId),
            eq(schema.programItem.abstractId, input.abstractId),
          ),
        )
        .limit(1);
      if (existing.length > 0) {
        throw new AlreadyExistsError(
          "That abstract is already in the program. Remove it from its current session first.",
        );
      }

      const nextOrder = await nextSortOrder(db, input.sessionId);
      // One-of rule: an abstract item sets abstractId only, leaving speakerId and
      // customTitle null.
      // The unique index on abstract_id settles a race with another chair: the
      // loser inserts nothing and gets the same error as the check above.
      const [created] = await db
        .insert(schema.programItem)
        .values({
          sessionId: input.sessionId,
          abstractId: input.abstractId,
          kind,
          sortOrder: nextOrder,
        })
        .onConflictDoNothing({ target: schema.programItem.abstractId })
        .returning();
      if (!created) {
        throw new AlreadyExistsError(
          "That abstract is already in the program. Remove it from its current session first.",
        );
      }
      return created;
    },

    // Attach an invited speaker to a session. The speaker must belong to the same
    // meeting. One-of rule: a speaker item sets speakerId only.
    async addSpeakerItem(
      actor: Actor,
      input: { sessionId: string; speakerId: string; kind?: ProgramItemKind },
    ) {
      const session = await chairSession(db, actor, input.sessionId);

      const speaker = await db.query.invitedSpeaker.findFirst({
        where: eq(schema.invitedSpeaker.id, input.speakerId),
      });
      if (!speaker) throw new NotFoundError("speaker not found");
      if (speaker.editionId !== session.editionId) {
        throw new ValidationError("That speaker belongs to a different meeting.");
      }
      const kind = assertKind(input.kind ?? "keynote");

      const already = await db.query.programItem.findFirst({
        columns: { id: true },
        where: and(
          eq(schema.programItem.sessionId, input.sessionId),
          eq(schema.programItem.speakerId, input.speakerId),
        ),
      });
      const taken = () => new AlreadyExistsError("That speaker is already in this session.");
      if (already) throw taken();

      const nextOrder = await nextSortOrder(db, input.sessionId);
      const [created] = await db
        .insert(schema.programItem)
        .values({
          sessionId: input.sessionId,
          speakerId: input.speakerId,
          kind,
          sortOrder: nextOrder,
        })
        .onConflictDoNothing()
        .returning();
      if (!created) throw taken();
      return created;
    },

    async addCustom(
      actor: Actor,
      input: {
        sessionId: string;
        customTitle: string;
        kind?: ProgramItemKind;
        note?: string;
      },
    ) {
      await chairSession(db, actor, input.sessionId);
      const title = input.customTitle.trim();
      if (!title) throw new ValidationError("Item title is required.");
      const kind = assertKind(input.kind ?? "other");

      const nextOrder = await nextSortOrder(db, input.sessionId);
      // One-of rule: a custom item sets customTitle only.
      const [created] = await db
        .insert(schema.programItem)
        .values({
          sessionId: input.sessionId,
          customTitle: title,
          kind,
          note: input.note?.trim() || null,
          sortOrder: nextOrder,
        })
        .returning();
      return created;
    },

    async update(actor: Actor, itemId: string, patch: ProgramItemPatch) {
      const { item, session } = await chairItem(db, actor, itemId);

      const set: Partial<typeof schema.programItem.$inferInsert> = {};
      if (patch.kind !== undefined) {
        const abs = item.abstractId
          ? await db.query.abstract.findFirst({ where: eq(schema.abstract.id, item.abstractId) })
          : undefined;
        set.kind = abs ? await abstractKind(db, abs, patch.kind) : assertKind(patch.kind);
      }
      // customTitle applies to plain custom items only (no abstract, no speaker);
      // ignore it for abstract and speaker items.
      if (patch.customTitle !== undefined && item.abstractId === null && item.speakerId === null) {
        const t = patch.customTitle.trim();
        if (!t) throw new ValidationError("Item title is required.");
        set.customTitle = t;
      }
      if (patch.note !== undefined) set.note = patch.note?.trim() || null;
      if (patch.time !== undefined) {
        const day = sessionDay(session);
        if (patch.time && !day) throw new ValidationError("Set the session's date first.");
        set.startsAt = patch.time ? centralMoment(`${day}T${patch.time}`) : null;
        const at = set.startsAt?.getTime();
        const { startsAt, endsAt } = session;
        if (at && ((startsAt && at < startsAt.getTime()) || (endsAt && at >= endsAt.getTime()))) {
          throw new ValidationError("That time is outside the session. Check the session's times.");
        }
      }
      if (Object.keys(set).length > 0) {
        await db.update(schema.programItem).set(set).where(eq(schema.programItem.id, itemId));
      }
      return db.query.programItem.findFirst({
        where: eq(schema.programItem.id, itemId),
      });
    },

    async remove(actor: Actor, itemId: string) {
      await chairItem(db, actor, itemId);
      await db.delete(schema.programItem).where(eq(schema.programItem.id, itemId));
      return { id: itemId };
    },

    async reorder(actor: Actor, sessionId: string, orderedItemIds: string[]) {
      const session = await db.query.programSession.findFirst({
        where: eq(schema.programSession.id, sessionId),
      });
      if (!session) throw new NotFoundError();
      if (!isChair(actor, session.editionId)) throw new ForbiddenError();
      const existing = await db
        .select({ id: schema.programItem.id })
        .from(schema.programItem)
        .where(eq(schema.programItem.sessionId, sessionId));
      const validIds = new Set(existing.map((i) => i.id));
      const updates = orderedItemIds
        .filter((id) => validIds.has(id))
        .map((id, order) =>
          db
            .update(schema.programItem)
            .set({ sortOrder: order })
            .where(eq(schema.programItem.id, id)),
        );
      await runBatch(db, updates);
      return { sessionId };
    },
  };
}
