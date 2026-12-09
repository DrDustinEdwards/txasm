import { and, count, desc, eq, gte, inArray, or } from "drizzle-orm";
import * as schema from "../../db/schema";
import { chunked, likeContains, rowsPerInsert } from "@dustinedwards/site-runtime/d1";
import { type Actor, type DB, ForbiddenError, isChair, runBatch } from "./core";

import { SENT_EMAIL_FIND_MAX, SENT_EMAIL_KINDS, type SentEmailKind } from "../vocab";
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

/** The most rows one read of the log returns. */
export const SENT_EMAIL_PAGE_MAX = 200;

// The meeting's rows of the kinds named, holding the find text in the address, the name or the subject.
function matching(editionId: string, kinds?: SentEmailKind[], text?: string) {
  const needle = (text ?? "").trim().slice(0, SENT_EMAIL_FIND_MAX);
  return and(
    eq(schema.sentEmail.editionId, editionId),
    kinds?.length ? inArray(schema.sentEmail.kind, kinds) : undefined,
    needle
      ? or(
          likeContains(schema.sentEmail.toEmail, needle),
          likeContains(schema.sentEmail.toName, needle),
          likeContains(schema.sentEmail.subject, needle),
        )
      : undefined,
  );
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

    /**
     * The meeting's sent mail, newest first: of the kinds named (every kind when none), with `text` in the address, the
     * name or the subject, the `limit` rows from `offset`. The search runs in SQL, so it reaches every logged mail.
     */
    async list(
      actor: Actor,
      editionId: string,
      options: { kinds?: SentEmailKind[]; text?: string; offset?: number; limit?: number } = {},
    ) {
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
        .where(matching(editionId, options.kinds, options.text))
        .orderBy(desc(schema.sentEmail.createdAt), desc(schema.sentEmail.id))
        .limit(options.limit ?? SENT_EMAIL_PAGE_MAX)
        .offset(options.offset ?? 0);
    },

    /**
     * How many mails the meeting logged: of each kind (the find text left out, so a filter's count is its whole list),
     * and how many of `kinds` hold `text`, the rows `list` pages through.
     */
    async counts(
      actor: Actor,
      editionId: string,
      options: { kinds?: SentEmailKind[]; text?: string } = {},
    ) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const [byKind, [found]] = await Promise.all([
        db
          .select({ kind: schema.sentEmail.kind, n: count() })
          .from(schema.sentEmail)
          .where(eq(schema.sentEmail.editionId, editionId))
          .groupBy(schema.sentEmail.kind),
        db
          .select({ n: count() })
          .from(schema.sentEmail)
          .where(matching(editionId, options.kinds, options.text)),
      ]);
      const kinds = new Map(byKind.map((row) => [row.kind, row.n]));
      return {
        logged: byKind.reduce((sum, row) => sum + row.n, 0),
        byKind: Object.fromEntries(
          SENT_EMAIL_KINDS.map((kind) => [kind, kinds.get(kind) ?? 0]),
        ) as Record<SentEmailKind, number>,
        matching: found?.n ?? 0,
      };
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
