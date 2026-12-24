import { and, count, eq, getTableColumns, isNotNull, notInArray, or, sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import * as schema from "../../db/schema";
import type { DB } from "./core";

// What deleting a person does. The sign-in side goes: sessions, passkeys, linked
// accounts and the user row itself, with the email and name. What the person put
// into a Meeting stays, because abstracts, reviews and the work done
// for a meeting belong to that meeting and its archive: the
// abstract with its author line as typed and the scores. Each of those
// rows is handed to a "Deleted account" user made for the person (handOverRecords),
// so nothing is orphaned and no foreign key breaks. Any active role grant (admin,
// chair, reviewer, judge) still blocks deletion: someone who runs or serves a meeting hands that over first.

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

// The people the public pages name: an officer, an award recipient or someone who served a meeting.
function publicPeople(db: DB) {
  const ids = (table: SQLiteTable, column: SQLiteColumn) =>
    db.select({ id: column }).from(table).where(isNotNull(column));
  return ids(schema.branchOfficer, schema.branchOfficer.personId)
    .union(ids(schema.awardRecipient, schema.awardRecipient.personId))
    .union(ids(schema.meetingRole, schema.meetingRole.personId));
}

export function createAccount(db: DB) {
  return {
    // Whether the user holds an active role grant of any kind, which they hand over before deleting: empty when the
    // account can be deleted.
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
        // Health-adjacent and third-party details go now. The name and email stay with the payment record until the
        // meeting is deleted_record_years old; the date written here is what the daily prune goes by (retention.ts).
        db
          .update(schema.registration)
          .set({
            dietary: null,
            accessNeeds: null,
            emergencyContact: null,
            accountDeletedAt: new Date(),
          })
          .where(
            // One handed to the person it is for is theirs, not the one who registered it: it goes with their own account.
            account
              ? or(
                  and(
                    eq(schema.registration.registeredById, userId),
                    eq(schema.registration.heldByAttendee, false),
                  ),
                  eq(schema.registration.email, account.email.toLowerCase()),
                )
              : and(
                  eq(schema.registration.registeredById, userId),
                  eq(schema.registration.heldByAttendee, false),
                ),
          ),
        ...(account
          ? [
              // A faculty mentor's own address, typed on a student's abstract, goes with the mentor's account.
              db
                .update(schema.abstract)
                .set({ mentorEmail: null, mentorName: null })
                .where(sql`lower(${schema.abstract.mentorEmail}) = ${account.email.toLowerCase()}`),
              // A meeting plan's contact with this address keeps the name the organizers typed, and loses how to reach them.
              db
                .update(schema.planContact)
                .set({ email: null, phone: null })
                .where(eq(schema.planContact.email, account.email.toLowerCase())),
              // The address no longer finds the person, unless the person is named on a public page.
              db
                .delete(schema.personEmail)
                .where(
                  and(
                    eq(schema.personEmail.email, account.email.toLowerCase()),
                    notInArray(schema.personEmail.personId, publicPeople(db)),
                  ),
                ),
            ]
          : []),
        ...repoint,
      ]);
    },
  };
}
