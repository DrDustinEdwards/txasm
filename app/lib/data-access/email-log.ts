import { and, desc, eq, gte, inArray } from "drizzle-orm";
import * as schema from "../../db/schema";
import { chunked, rowsPerInsert } from "@dustinedwards/site-runtime/d1";
import { type Actor, type DB, ForbiddenError, isChair, runBatch } from "./core";

import type { SentEmailKind } from "../vocab";
import type { SentEmailOutcome } from "../../db/outreach-schema";

export interface SentEmailInput {
  editionId: string;
  kind: SentEmailKind;
  toEmail: string;
  toName?: string | null;
  subject: string;
  outcome: SentEmailOutcome;
  detail?: string | null;
}

// The record of mail sent for a meeting: who was told what and when, so a chair can see who has had a reminder and a
// refused send is not lost. A chair reads their meeting's log; a row is written only by the server flow that sent.
export function createEmailLog(db: DB) {
  return {
    async record(actor: Actor, rows: SentEmailInput[]) {
      for (const editionId of new Set(rows.map((row) => row.editionId))) {
        if (!isChair(actor, editionId)) throw new ForbiddenError();
      }
      if (rows.length === 0) return;
      const values = rows.map((row) => ({
        editionId: row.editionId,
        kind: row.kind,
        toEmail: row.toEmail.trim().toLowerCase(),
        toName: row.toName ?? null,
        subject: row.subject,
        outcome: row.outcome,
        detail: row.detail ?? null,
        sentById: actor.userId,
      }));
      // Ten bound values a row: one statement holds ten rows, and a reminder goes to more people than that.
      await runBatch(
        db,
        chunked(values, rowsPerInsert(10)).map((part) => db.insert(schema.sentEmail).values(part)),
      );
    },

    /** The meeting's sent mail, newest first. */
    async list(actor: Actor, editionId: string, kinds?: SentEmailKind[], limit = 200) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      return db
        .select({
          id: schema.sentEmail.id,
          kind: schema.sentEmail.kind,
          toEmail: schema.sentEmail.toEmail,
          toName: schema.sentEmail.toName,
          subject: schema.sentEmail.subject,
          outcome: schema.sentEmail.outcome,
          detail: schema.sentEmail.detail,
          sentBy: schema.user.name,
          createdAt: schema.sentEmail.createdAt,
        })
        .from(schema.sentEmail)
        .leftJoin(schema.user, eq(schema.user.id, schema.sentEmail.sentById))
        .where(
          and(
            eq(schema.sentEmail.editionId, editionId),
            kinds?.length ? inArray(schema.sentEmail.kind, kinds) : undefined,
          ),
        )
        .orderBy(desc(schema.sentEmail.createdAt))
        .limit(limit);
    },

    /** The most recent send of a kind for the meeting, of any recipient: when the chair last ran it. */
    async lastRun(actor: Actor, editionId: string, kind: SentEmailKind) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const [row] = await db
        .select({ at: schema.sentEmail.createdAt, outcome: schema.sentEmail.outcome })
        .from(schema.sentEmail)
        .where(and(eq(schema.sentEmail.editionId, editionId), eq(schema.sentEmail.kind, kind)))
        .orderBy(desc(schema.sentEmail.createdAt))
        .limit(1);
      return row ?? null;
    },

    /** The last attempt to mail each address a kind of message for the meeting, and how it came out. */
    async lastSent(actor: Actor, editionId: string, kind: SentEmailKind, since?: Date) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const rows = await db
        .select({
          toEmail: schema.sentEmail.toEmail,
          createdAt: schema.sentEmail.createdAt,
          outcome: schema.sentEmail.outcome,
        })
        .from(schema.sentEmail)
        .where(
          and(
            eq(schema.sentEmail.editionId, editionId),
            eq(schema.sentEmail.kind, kind),
            since ? gte(schema.sentEmail.createdAt, since) : undefined,
          ),
        )
        .orderBy(schema.sentEmail.createdAt);
      return new Map(rows.map((row) => [row.toEmail, { at: row.createdAt, outcome: row.outcome }]));
    },
  };
}
