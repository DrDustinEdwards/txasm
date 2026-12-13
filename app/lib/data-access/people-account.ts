import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import { type Actor, type DB, ForbiddenError, can, runBatch } from "./core";
import { membershipOf } from "./membership";
import { personIdForEmail } from "./people-find";
import { meetingsAttended } from "./people-activity";
import { PROGRAM_PUBLIC_STATUSES, abstractsArePublic } from "./program-model";
import { meetingRolesOf } from "./service";
import { inRealMeeting, realMeeting } from "./real-only";

// A signed-in person and their own record. An account reaches its person through person_email: the address it signed
// in with (proved by the emailed link or a passkey bound to it) against the addresses on file for each person. No
// address on file, no record; nothing is guessed from a name.

const lower = (email: string) => email.trim().toLowerCase();

export function createPeopleAccount(db: DB) {
  return {
    /**
     * Copies the addresses already typed on linked officer rows and author lines onto their people, so a later
     * sign-in finds them. An address already on another person is left alone. Never shown.
     */
    async collectEmails(actor: Actor): Promise<{ onFile: number }> {
      if (!can(actor, "people")) throw new ForbiddenError();
      const officers = await db
        .select({ personId: schema.branchOfficer.personId, email: schema.branchOfficer.email })
        .from(schema.branchOfficer)
        .where(
          and(isNotNull(schema.branchOfficer.personId), isNotNull(schema.branchOfficer.email)),
        );
      // An address typed on an author line is the submitter's word for it. Only one that belongs to the account
      // linked to that author (the account's own sign-in address) is on file, so a typed address cannot give a
      // stranger someone else's record.
      const authors = await db
        .select({ personId: schema.author.personId, email: schema.author.email })
        .from(schema.author)
        .innerJoin(schema.user, eq(schema.user.id, schema.author.userId))
        .where(
          and(
            inRealMeeting(
              sql`(select edition_id from abstract where id = ${schema.author.abstractId})`,
            ),
            isNotNull(schema.author.personId),
            isNotNull(schema.author.email),
            sql`lower(${schema.author.email}) = lower(${schema.user.email})`,
          ),
        );
      const served = await db
        .select({ personId: schema.meetingRole.personId, email: schema.meetingRole.email })
        .from(schema.meetingRole)
        .where(
          and(
            inRealMeeting(schema.meetingRole.editionId),
            isNotNull(schema.meetingRole.personId),
            isNotNull(schema.meetingRole.email),
          ),
        );
      const seen = new Map<string, string>();
      for (const r of [...officers, ...authors, ...served]) {
        const email = lower(r.email ?? "");
        if (email.includes("@") && r.personId && !seen.has(email)) seen.set(email, r.personId);
      }
      const statements: BatchItem<"sqlite">[] = [...seen].map(([email, personId]) =>
        db.insert(schema.personEmail).values({ personId, email }).onConflictDoNothing(),
      );
      for (let i = 0; i < statements.length; i += 60) {
        await runBatch(db, statements.slice(i, i + 60));
      }
      const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(schema.personEmail);
      return { onFile: n };
    },

    /** The record behind a signed-in address: who they are, what they served, won, mentored and presented. */
    async recordForEmail(email: string) {
      // A merged person's record is the one it was merged into.
      const personId = await personIdForEmail(db, email);
      if (!personId) return null;
      const [person] = await db.select().from(schema.person).where(eq(schema.person.id, personId));
      if (!person) return null;
      const [officers, awards, mentored, abstracts, roles, membership] = await Promise.all([
        db
          .select()
          .from(schema.branchOfficer)
          .where(eq(schema.branchOfficer.personId, personId))
          .orderBy(asc(schema.branchOfficer.termStart)),
        db
          .select({
            id: schema.awardRecipient.id,
            year: schema.awardRecipient.year,
            award: schema.award.name,
            awardSlug: schema.award.slug,
          })
          .from(schema.awardRecipient)
          .innerJoin(schema.award, eq(schema.award.id, schema.awardRecipient.awardId))
          .where(
            and(
              inRealMeeting(schema.awardRecipient.editionId),
              eq(schema.awardRecipient.personId, personId),
            ),
          )
          .orderBy(desc(schema.awardRecipient.year)),
        db
          .select({
            id: schema.awardRecipient.id,
            year: schema.awardRecipient.year,
            award: schema.award.name,
            student: schema.awardRecipient.personName,
          })
          .from(schema.awardRecipient)
          .innerJoin(schema.award, eq(schema.award.id, schema.awardRecipient.awardId))
          .where(
            and(
              inRealMeeting(schema.awardRecipient.editionId),
              eq(schema.awardRecipient.mentorPersonId, personId),
            ),
          )
          .orderBy(desc(schema.awardRecipient.year)),
        db
          .select({
            id: schema.abstract.id,
            title: schema.abstract.title,
            code: schema.abstract.code,
            meeting: schema.edition.name,
            meetingSlug: schema.edition.slug,
            year: schema.edition.year,
            status: schema.edition.status,
            abstractsPublicAt: schema.edition.abstractsPublicAt,
          })
          .from(schema.author)
          .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
          .innerJoin(schema.edition, eq(schema.edition.id, schema.abstract.editionId))
          .where(
            and(
              realMeeting,
              eq(schema.author.personId, personId),
              eq(schema.abstract.status, "accepted"),
              isNull(schema.abstract.withdrawnAt),
            ),
          )
          .orderBy(desc(schema.edition.year)),
        meetingRolesOf(db, personId),
        membershipOf(db, personId),
      ]);
      const meetings = await meetingsAttended(db, personId);
      const schools = await db
        .select()
        .from(schema.personInstitution)
        .where(eq(schema.personInstitution.personId, personId))
        .orderBy(asc(schema.personInstitution.institution));
      return {
        person,
        schools,
        officers,
        awards,
        mentored,
        // An abstract's page exists once its meeting's abstracts are public.
        abstracts: abstracts.map(({ status, abstractsPublicAt, ...a }) => ({
          ...a,
          linked: abstractsArePublic({ status, abstractsPublicAt }),
        })),
        roles,
        membership,
        // Linked only where the meeting's page is public.
        meetings: meetings.map((m) => ({
          ...m,
          linked: PROGRAM_PUBLIC_STATUSES.includes(m.status),
        })),
      };
    },
  };
}
