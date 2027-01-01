import { and, count, eq, getTableColumns, isNotNull, not, or, sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import * as schema from "../../db/schema";
import { inList } from "@dustinedwards/site-runtime/d1";
import type { DB } from "./core";
import { mergedGroup, personIdForEmail, provedRow } from "./people-find";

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

// Columns that hold a user's id as plain text, with no foreign key: who sent a mail, handled a payment matter or wrote
// a ledger line. They go to the "Deleted account" user too, so no id of a deleted account is left behind.
const ACTOR_COLUMNS: ReadonlyArray<[SQLiteTable, SQLiteColumn]> = [
  [schema.sentEmail, schema.sentEmail.sentById],
  [schema.paymentDispute, schema.paymentDispute.handledById],
  [schema.unmatchedPaymentEvent, schema.unmatchedPaymentEvent.handledById],
  [schema.registrationEntry, schema.registrationEntry.actorId],
];

// The people the public pages name: an officer, an award recipient or someone who served a meeting, on its program too.
function publicPeople(db: DB) {
  const ids = (table: SQLiteTable, column: SQLiteColumn) =>
    db.select({ id: column }).from(table).where(isNotNull(column));
  return ids(schema.branchOfficer, schema.branchOfficer.personId)
    .union(ids(schema.awardRecipient, schema.awardRecipient.personId))
    .union(ids(schema.meetingRole, schema.meetingRole.personId))
    .union(ids(schema.invitedSpeaker, schema.invitedSpeaker.personId))
    .union(ids(schema.programSession, schema.programSession.moderatorPersonId));
}

export function createAccount(db: DB) {
  /**
   * What deleting the account does with each address on its person's record: `proved` are the person's own, `removed`
   * leave the record, and `listed` are the removed ones no list files again. A person named on a public page keeps the
   * addresses the branch filed; the ones they added go. An address typed and never confirmed may be somebody else's, so
   * only the claim itself goes.
   */
  async function addressesOf(signIn: string | null) {
    if (!signIn) return { proved: [], removed: [], listed: [] };
    const own = signIn.trim().toLowerCase();
    const personId = await personIdForEmail(db, own);
    const group = personId ? await mergedGroup(db, personId) : [];
    const [rows, named] = await Promise.all([
      db.select().from(schema.personEmail).where(inList(schema.personEmail.personId, group)),
      publicPeople(db),
    ]);
    const isNamed = named.some((row) => group.includes(row.id as string));
    const leaving = rows.filter((row) => row.source === "account" || !isNamed);
    const claim = (row: (typeof rows)[number]) => row.source === "account" && !row.verified;
    const kept = rows.some((row) => row.email === own && !leaving.includes(row));
    const signInToo = kept ? [] : [own];
    return {
      proved: [own, ...rows.filter(provedRow).map((row) => row.email)],
      removed: [...signInToo, ...leaving.map((row) => row.email)],
      listed: [...signInToo, ...leaving.filter((row) => !claim(row)).map((row) => row.email)],
    };
  }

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
      const { proved, removed, listed } = await addressesOf(account?.email ?? null);
      const repoint = [...ACCOUNT_REFERENCES, ...ACTOR_COLUMNS].map(([table, column]) => {
        const key = Object.entries(getTableColumns(table)).find(([, c]) => c === column)?.[0];
        if (!key) throw new Error(`no column ${column.name} in its table`);
        return db
          .update(table)
          .set({ [key]: heir } as never)
          .where(eq(column, userId));
      });
      const theirOwn = inList(sql`lower(${schema.registration.email})`, proved);
      // A registration they handed to someone else is no longer theirs, so nothing above or in the daily prune reaches
      // the hand-over's ledger line, which names them as "First Last (address)". That side of the line goes now.
      const namedInTransfers = (["fromText", "toText"] as const).flatMap((side) =>
        proved.map((address) => {
          const ending = `(${address})`;
          return db
            .update(schema.registrationEntry)
            .set({ [side]: "Deleted account" })
            .where(
              and(
                eq(schema.registrationEntry.kind, "transfer"),
                sql`substr(lower(${schema.registrationEntry[side]}), ${-ending.length}) = ${ending}`,
              ),
            );
        }),
      );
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
            or(
              eq(schema.author.userId, userId),
              inList(sql`lower(${schema.author.email})`, proved),
            ),
          ),
        // A registration made for someone else is that person's: it is handed to them whole, so they can still pay,
        // change, and cancel it, and it goes with their own account.
        db
          .update(schema.registration)
          .set({ heldByAttendee: true })
          .where(and(eq(schema.registration.registeredById, userId), not(theirOwn))),
        // The person's own health-adjacent details go now. The name and email stay with the payment record until the
        // meeting is deleted_record_years old; the date written here is what the daily prune goes by (retention.ts).
        db
          .update(schema.registration)
          .set({
            dietary: null,
            accessNeeds: null,
            emergencyContact: null,
            accountDeletedAt: new Date(),
          })
          .where(theirOwn),
        // A faculty mentor's own address, typed on a student's abstract, goes with the mentor's account.
        db
          .update(schema.abstract)
          .set({ mentorEmail: null, mentorName: null })
          .where(inList(sql`lower(${schema.abstract.mentorEmail})`, proved)),
        // A meeting plan's contact with this address keeps the name the organizers typed, and loses how to reach them.
        db
          .update(schema.planContact)
          .set({ email: null, phone: null })
          .where(inList(schema.planContact.email, proved)),
        // The addresses no longer find the person, and the nightly job has no list left to file them from again.
        db.delete(schema.personEmail).where(inList(schema.personEmail.email, removed)),
        db
          .delete(schema.contactImport)
          .where(inList(sql`lower(trim(${schema.contactImport.email}))`, listed)),
        // The branch's membership list keeps its line; loading it does not file the address again.
        db
          .update(schema.memberListEntry)
          .set({ emailAdded: true })
          .where(inList(schema.memberListEntry.email, listed)),
        // Whether mail reaches an address is forgotten only for the ones proved theirs: an unproved one may be somebody
        // else's, and mail to it would bounce again.
        db.delete(schema.undeliverableAddress).where(
          inList(
            schema.undeliverableAddress.email,
            listed.filter((email) => proved.includes(email)),
          ),
        ),
        ...namedInTransfers,
        ...repoint,
      ]);
    },
  };
}
