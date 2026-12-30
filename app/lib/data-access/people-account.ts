import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import * as schema from "../../db/schema";
import { inList, runBatch } from "@dustinedwards/site-runtime/d1";
import { type Actor, type DB, ForbiddenError, isAdmin } from "./core";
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

/** An address typed on an officer or meeting-role line, with the name beside it. */
export interface TypedAddress {
  name: string;
  email: string;
  personId: string;
}

/** How many typed addresses one press files: as many as the page names before it. */
const COLLECT_AT_ONCE = 25;

export function createPeopleAccount(db: DB) {
  return {
    /**
     * The addresses typed on linked officer and meeting-role rows that are on file for no one yet, a few at a time; the
     * ones named in `file` (as `personId:email`) are then filed on those people. Whoever signs in with one gets that person's record, and the
     * lines are typed by officers and chairs, so only an administrator files them, and only the ones the page showed.
     * An author line, which any submitter types, is not read.
     */
    async collectEmails(actor: Actor, file: string[] = []): Promise<{ waiting: TypedAddress[] }> {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const [officers, served] = await Promise.all([
        db
          .select({
            personId: schema.branchOfficer.personId,
            email: schema.branchOfficer.email,
            name: schema.branchOfficer.name,
          })
          .from(schema.branchOfficer)
          .where(
            and(isNotNull(schema.branchOfficer.personId), isNotNull(schema.branchOfficer.email)),
          ),
        db
          .select({
            personId: schema.meetingRole.personId,
            email: schema.meetingRole.email,
            name: schema.meetingRole.name,
          })
          .from(schema.meetingRole)
          .where(
            and(
              inRealMeeting(schema.meetingRole.editionId),
              isNotNull(schema.meetingRole.personId),
              isNotNull(schema.meetingRole.email),
            ),
          ),
      ]);
      const seen = new Map<string, TypedAddress & { personId: string }>();
      // An address typed on the lines of two people is neither's to file: it is left for a person to sort out.
      const shared = new Set<string>();
      for (const r of [...officers, ...served]) {
        const email = lower(r.email ?? "");
        if (!email.includes("@") || !r.personId) continue;
        const first = seen.get(email);
        if (first && first.personId !== r.personId) shared.add(email);
        if (!first) seen.set(email, { email, name: r.name ?? "", personId: r.personId });
      }
      for (const email of shared) seen.delete(email);
      const held = await db
        .select({ email: schema.personEmail.email })
        .from(schema.personEmail)
        .where(inList(schema.personEmail.email, [...seen.keys()]));
      for (const row of held) seen.delete(row.email);
      // Asked for as person and address, so one typed for someone else since the page was read is not filed.
      const filed = [...seen.values()].filter((row) =>
        file.includes(`${row.personId}:${row.email}`),
      );
      if (filed.length > 0) {
        await runBatch(
          db,
          filed.map(({ email, personId }) =>
            db.insert(schema.personEmail).values({ personId, email }).onConflictDoNothing(),
          ),
        );
        return { waiting: filed.map(({ name, email, personId }) => ({ name, email, personId })) };
      }
      const rows = [...seen.values()]
        .sort((a, b) => a.email.localeCompare(b.email))
        .slice(0, COLLECT_AT_ONCE);
      return { waiting: rows.map(({ name, email, personId }) => ({ name, email, personId })) };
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
