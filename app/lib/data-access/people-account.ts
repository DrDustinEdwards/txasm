import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "../../db/schema";
import { type Actor, type DB, ForbiddenError, isAdmin, runBatch } from "./core";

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
      if (!isAdmin(actor)) throw new ForbiddenError();
      const officers = await db
        .select({ personId: schema.branchOfficer.personId, email: schema.branchOfficer.email })
        .from(schema.branchOfficer)
        .where(
          and(isNotNull(schema.branchOfficer.personId), isNotNull(schema.branchOfficer.email)),
        );
      const authors = await db
        .select({ personId: schema.author.personId, email: schema.author.email })
        .from(schema.author)
        .where(and(isNotNull(schema.author.personId), isNotNull(schema.author.email)));
      const seen = new Map<string, string>();
      for (const r of [...officers, ...authors]) {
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
      const [match] = await db
        .select({ personId: schema.personEmail.personId })
        .from(schema.personEmail)
        .where(eq(schema.personEmail.email, lower(email)));
      if (!match) return null;
      // A merged person's record is the one it was merged into.
      let personId = match.personId;
      for (let hops = 0; hops < 20; hops += 1) {
        const [row] = await db
          .select({ mergedIntoId: schema.person.mergedIntoId })
          .from(schema.person)
          .where(eq(schema.person.id, personId));
        if (!row?.mergedIntoId) break;
        personId = row.mergedIntoId;
      }
      const [person] = await db.select().from(schema.person).where(eq(schema.person.id, personId));
      if (!person) return null;
      const [officers, awards, mentored, abstracts] = await Promise.all([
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
          .where(eq(schema.awardRecipient.personId, personId))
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
          .where(eq(schema.awardRecipient.mentorPersonId, personId))
          .orderBy(desc(schema.awardRecipient.year)),
        db
          .select({
            id: schema.abstract.id,
            title: schema.abstract.title,
            code: schema.abstract.code,
            meeting: schema.edition.name,
            meetingSlug: schema.edition.slug,
            year: schema.edition.year,
          })
          .from(schema.author)
          .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
          .innerJoin(schema.edition, eq(schema.edition.id, schema.abstract.editionId))
          .where(
            and(
              eq(schema.author.personId, personId),
              eq(schema.abstract.status, "accepted"),
              isNull(schema.abstract.withdrawnAt),
            ),
          )
          .orderBy(desc(schema.edition.year)),
      ]);
      return { person, officers, awards, mentored, abstracts };
    },
  };
}
