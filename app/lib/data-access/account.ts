import { and, count, eq, getTableColumns, sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import * as schema from "../../db/schema";
import type { DB } from "./core";

// What deleting a person does. The sign-in side goes: sessions, passkeys, linked
// accounts and the user row itself, with the email and name. What the person put
// into a Meeting stays, because abstracts, reviews and the work done
// for a meeting belong to that meeting and its archive: the
// abstract with its author line as typed and the scores. Each of those
// rows is handed to a "Deleted account" user made for the person (handOverRecords),
// so nothing is orphaned and no foreign key breaks. An active admin, chair or
// reviewer grant still blocks deletion: someone who runs a meeting hands that over
// first.

// Every column that refers to user.id without a cascade. tests/authorization.test.ts
// checks this against the real foreign keys, so a new reference cannot be missed.
export const ACCOUNT_REFERENCES: ReadonlyArray<[SQLiteTable, SQLiteColumn]> = [
  [schema.abstract, schema.abstract.submitterId],
  [schema.author, schema.author.userId],
  [schema.reviewAssignment, schema.reviewAssignment.reviewerId],
  [schema.reviewConflict, schema.reviewConflict.reviewerId],
  [schema.review, schema.review.reviewerId],
  [schema.roleGrant, schema.roleGrant.grantedById],
  [schema.reviewAssignment, schema.reviewAssignment.assignedById],
  [schema.reviewConflict, schema.reviewConflict.declaredById],
  [schema.decision, schema.decision.decidedById],
  [schema.decisionRelease, schema.decisionRelease.releasedById],
  [schema.document, schema.document.generatedById],
  [schema.abstractBook, schema.abstractBook.generatedById],
  // A registration is the meeting's attendance and payment record, so it stays.
  [schema.registration, schema.registration.registeredById],
  [schema.payment, schema.payment.payerId],
  [schema.judgeAssignment, schema.judgeAssignment.judgeId],
  [schema.judgeAssignment, schema.judgeAssignment.assignedById],
  [schema.judgeConflict, schema.judgeConflict.judgeId],
  // A contact message is the branch's record of who wrote, so it stays; only who handled it moves.
  [schema.contactMessage, schema.contactMessage.handledById],
];

export function createAccount(db: DB) {
  return {
    // Whether the user holds an active admin, chair or reviewer grant, which they hand
    // over before deleting: empty when the account can be deleted.
    async deletionBlockers(userId: string): Promise<Array<"role">> {
      const [{ n }] = await db
        .select({ n: count() })
        .from(schema.roleGrant)
        .where(and(eq(schema.roleGrant.userId, userId), eq(schema.roleGrant.status, "active")));
      return n > 0 ? ["role"] : [];
    },

    async handOverRecords(userId: string): Promise<void> {
      const heir = `deleted-${userId}`;
      const [account] = await db
        .select({ email: schema.user.email })
        .from(schema.user)
        .where(eq(schema.user.id, userId));
      const repoint = ACCOUNT_REFERENCES.map(([table, column]) => {
        const key = Object.entries(getTableColumns(table)).find(([, c]) => c === column)?.[0];
        if (!key) throw new Error(`no column ${column.name} in its table`);
        return db
          .update(table)
          .set({ [key]: heir } as never)
          .where(eq(column, userId));
      });
      await db.batch([
        db
          .insert(schema.user)
          .values({ id: heir, name: "Deleted account", email: `${heir}@deleted.invalid` })
          .onConflictDoNothing(),
        // The address goes from every author line it was typed on, including a
        // co-author line the submitter filled in with it.
        db
          .update(schema.author)
          .set({ email: null })
          .where(
            account
              ? sql`${schema.author.userId} = ${userId} or lower(${schema.author.email}) = ${account.email.toLowerCase()}`
              : eq(schema.author.userId, userId),
          ),
        ...repoint,
      ]);
    },
  };
}
