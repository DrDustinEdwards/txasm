import { slugify } from "@drdustinedwards/site-helpers/slug";
import { inList } from "@dustinedwards/site-runtime/d1";
import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import * as schema from "../../db/schema";
import { PUBLIC_MEETING_ROLES, type ProfileRole } from "../vocab";
import { type Actor, type DB, ForbiddenError, isAdmin, NotFoundError, runBatch } from "./core";
import { mergedGroup } from "./people-activity";
import { personIdForEmail } from "./people-find";
import { PROGRAM_PUBLIC_STATUSES } from "./program-model";
import { createSettings } from "./settings";
import { meetingRolesOf } from "./service";

// Public profile pages, /people/<slug>. Who gets one is the platform setting profile_roles, never code: a person is
// eligible when the record holds one of the groups the setting lists, and not hidden (the person's own choice on
// /my/record, or an admin's). The slug is made from the name the first time a person is eligible and never changes.
// A page shows only what the record holds.

/** The people the record puts in each group: the person ids as printed on the rows, merged or not. */
function groupColumns(db: DB, role: ProfileRole, group: string[] | null) {
  const only = (column: SQLiteColumn) => (group ? inArray(column, group) : isNotNull(column));
  switch (role) {
    case "officer":
      return db
        .select({ id: schema.branchOfficer.personId })
        .from(schema.branchOfficer)
        .where(only(schema.branchOfficer.personId));
    // Winners of student awards are students, and students get no page (Dustin, 2026-12-08).
    case "award_recipient":
      return db
        .select({ id: schema.awardRecipient.personId })
        .from(schema.awardRecipient)
        .innerJoin(schema.award, eq(schema.award.id, schema.awardRecipient.awardId))
        .where(and(eq(schema.award.forStudents, false), only(schema.awardRecipient.personId)));
    case "award_mentor":
      return db
        .select({ id: schema.awardRecipient.mentorPersonId })
        .from(schema.awardRecipient)
        .where(only(schema.awardRecipient.mentorPersonId));
    case "organizer":
    case "speaker":
      return db
        .select({ id: schema.meetingRole.personId })
        .from(schema.meetingRole)
        .where(and(eq(schema.meetingRole.role, role), only(schema.meetingRole.personId)));
    // Faculty are the presenting authors of faculty-level accepted abstracts: the abstract's level is the only place the
    // record says who is faculty, and it applies to the person who presents it, not to a student co-author.
    case "faculty":
      return db
        .select({ id: schema.author.personId })
        .from(schema.author)
        .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
        .innerJoin(schema.edition, eq(schema.edition.id, schema.abstract.editionId))
        .where(
          and(
            eq(schema.author.isPresenting, true),
            eq(schema.abstract.level, "faculty"),
            eq(schema.abstract.status, "accepted"),
            isNull(schema.abstract.withdrawnAt),
            // Only once the meeting is public, the same rule as the page's abstract list, so a faculty page is never a
            // name with nothing under it.
            inArray(schema.edition.status, [...PROGRAM_PUBLIC_STATUSES]),
            only(schema.author.personId),
          ),
        );
  }
}

/**
 * The people with a page right now: top people (a merged person counts for the one it was merged into) in a listed
 * group and not hidden. With `only`, just that person's group is read.
 */
async function eligiblePeople(
  db: DB,
  roles: readonly ProfileRole[],
  only?: string,
  includeHidden = false,
) {
  if (roles.length === 0) return [];
  const group = only ? await mergedGroup(db, only) : null;
  const printed = (await Promise.all(roles.map((role) => groupColumns(db, role, group)))).flat();
  const ids = [...new Set(printed.flatMap((r) => (r.id ? [r.id] : [])))];
  if (ids.length === 0) return [];
  const merged = await mergedMap(db);
  const tops = new Set(ids.map((id) => topOf(merged, id)));
  return db
    .select()
    .from(schema.person)
    .where(
      and(
        inList(schema.person.id, [...tops]),
        isNull(schema.person.mergedIntoId),
        includeHidden ? undefined : eq(schema.person.hidden, false),
      ),
    );
}

/** Every merged person's id and the person it was merged into. */
async function mergedMap(db: DB): Promise<Map<string, string>> {
  const rows = await db
    .select({ id: schema.person.id, into: schema.person.mergedIntoId })
    .from(schema.person)
    .where(isNotNull(schema.person.mergedIntoId));
  return new Map(rows.map((r) => [r.id, r.into as string]));
}

function topOf(merged: Map<string, string>, id: string): string {
  let top = id;
  for (let hops = 0; hops < 20 && merged.has(top); hops += 1) top = merged.get(top)!;
  return top;
}

/** Every id that folds into a person with a page, to that page's slug: the lookup the public pages link names with. */
export async function profileSlugs(db: DB): Promise<Map<string, string>> {
  const { profileRoles } = await createSettings(db).get();
  const people = (await eligiblePeople(db, profileRoles)).filter((p) => p.slug);
  const slugOf = new Map(people.map((p) => [p.id, p.slug as string]));
  const merged = await mergedMap(db);
  if (slugOf.size === 0) return slugOf;
  for (const [id] of await mergedMap(db)) {
    const top = topOf(merged, id);
    if (slugOf.has(top)) slugOf.set(id, slugOf.get(top)!);
  }
  return slugOf;
}

/** Gives every person who is eligible and has no slug one, from the name; returns how many were given. */
export async function assignSlugs(db: DB): Promise<number> {
  const { profileRoles } = await createSettings(db).get();
  const waiting = (await eligiblePeople(db, profileRoles))
    .filter((p) => !p.slug)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  if (waiting.length === 0) return 0;
  const taken = new Set(
    (
      await db
        .select({ slug: schema.person.slug })
        .from(schema.person)
        .where(isNotNull(schema.person.slug))
    ).map((r) => r.slug),
  );
  const statements: BatchItem<"sqlite">[] = [];
  for (const person of waiting) {
    const base = slugify(person.displayName, { max: 60 }) || "person";
    let slug = base;
    for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${n}`;
    taken.add(slug);
    statements.push(db.update(schema.person).set({ slug }).where(eq(schema.person.id, person.id)));
  }
  for (let i = 0; i < statements.length; i += 60) await runBatch(db, statements.slice(i, i + 60));
  return waiting.length;
}

export function createPersonProfiles(db: DB) {
  return {
    /** Admin: gives the pages their addresses now (also run daily and after matching). */
    async assignProfileSlugs(actor: Actor): Promise<number> {
      if (!isAdmin(actor)) throw new ForbiddenError();
      return assignSlugs(db);
    },

    /** Unattended (the daily job): the same as the admin's button. */
    assignSlugsNow: () => assignSlugs(db),

    /** Public: the people with a page, for the sitemap. */
    async listProfiles() {
      const { profileRoles } = await createSettings(db).get();
      return (await eligiblePeople(db, profileRoles))
        .flatMap((p) => (p.slug ? [{ slug: p.slug, updatedAt: p.updatedAt }] : []))
        .sort((a, b) => a.slug.localeCompare(b.slug));
    },

    /** Public: slug for each person id (merged ones included) that has a page; the pages link names with it. */
    profileLinks: () => profileSlugs(db),

    /**
     * Public: what the record holds for the person at /people/<slug>, or a not-found. A person the setting no longer
     * lists, a hidden one and a merged one have no page, whatever slug they were given.
     */
    async getProfile(slug: string) {
      const [found] = await db.select().from(schema.person).where(eq(schema.person.slug, slug));
      if (!found || found.mergedIntoId || found.hidden) throw new NotFoundError();
      const { profileRoles } = await createSettings(db).get();
      if (!(await eligiblePeople(db, profileRoles, found.id)).some((p) => p.id === found.id)) {
        throw new NotFoundError();
      }
      const group = await mergedGroup(db, found.id);
      const links = await profileSlugs(db);
      const [officers, awards, mentored, abstracts, roles] = await Promise.all([
        db
          .select()
          .from(schema.branchOfficer)
          .where(inArray(schema.branchOfficer.personId, group))
          .orderBy(desc(schema.branchOfficer.termStart)),
        db
          .select({
            id: schema.awardRecipient.id,
            year: schema.awardRecipient.year,
            category: schema.awardRecipient.category,
            placement: schema.awardRecipient.placement,
            award: schema.award.name,
            awardSlug: schema.award.slug,
          })
          .from(schema.awardRecipient)
          .innerJoin(schema.award, eq(schema.award.id, schema.awardRecipient.awardId))
          .where(inArray(schema.awardRecipient.personId, group))
          .orderBy(desc(schema.awardRecipient.year)),
        db
          .select({
            id: schema.awardRecipient.id,
            year: schema.awardRecipient.year,
            student: schema.awardRecipient.personName,
            studentId: schema.awardRecipient.personId,
            award: schema.award.name,
            awardSlug: schema.award.slug,
          })
          .from(schema.awardRecipient)
          .innerJoin(schema.award, eq(schema.award.id, schema.awardRecipient.awardId))
          .where(inArray(schema.awardRecipient.mentorPersonId, group))
          .orderBy(desc(schema.awardRecipient.year)),
        db
          .select({
            id: schema.abstract.id,
            title: schema.abstract.title,
            meeting: schema.edition.name,
            meetingSlug: schema.edition.slug,
            year: schema.edition.year,
            presenting: schema.author.isPresenting,
          })
          .from(schema.author)
          .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
          .innerJoin(schema.edition, eq(schema.edition.id, schema.abstract.editionId))
          .where(
            and(
              inArray(schema.author.personId, group),
              eq(schema.abstract.status, "accepted"),
              isNull(schema.abstract.withdrawnAt),
              // The abstract page exists only once the meeting is public.
              inArray(schema.edition.status, [...PROGRAM_PUBLIC_STATUSES]),
            ),
          )
          .orderBy(desc(schema.edition.year), asc(schema.abstract.title)),
        // A merge repoints the service rows, so the top person's id finds them all.
        meetingRolesOf(db, found.id).then((own) =>
          own.filter((r) => (PUBLIC_MEETING_ROLES as readonly string[]).includes(r.role)),
        ),
      ]);
      return {
        person: {
          slug,
          displayName: found.displayName,
          institution: found.institution,
          orcid: found.orcid,
          updatedAt: found.updatedAt,
        },
        officers,
        awards,
        mentored: mentored.map(({ studentId, ...m }) => ({
          ...m,
          studentProfile: studentId ? (links.get(studentId) ?? null) : null,
        })),
        abstracts,
        roles,
      };
    },

    /** The signed-in person hides or shows their own page; showing it also gives the page its address if it has none. */
    async setOwnPageHidden(user: { email: string }, hidden: boolean): Promise<void> {
      const personId = await personIdForEmail(db, user.email);
      if (!personId) throw new NotFoundError();
      await db.update(schema.person).set({ hidden }).where(eq(schema.person.id, personId));
      if (!hidden) await assignSlugs(db);
    },

    /** Whether the signed-in person's own page is live, and where. */
    async ownPage(user: { email: string }) {
      const personId = await personIdForEmail(db, user.email);
      if (!personId) return null;
      const { profileRoles } = await createSettings(db).get();
      const [person] = await db
        .select({ slug: schema.person.slug, hidden: schema.person.hidden })
        .from(schema.person)
        .where(eq(schema.person.id, personId));
      const qualifies = (await eligiblePeople(db, profileRoles, personId, true)).some(
        (p) => p.id === personId,
      );
      return {
        hidden: person?.hidden ?? false,
        qualifies,
        // A page is live when the record qualifies and the person has not hidden it.
        slug: qualifies && !person?.hidden ? (person?.slug ?? null) : null,
      };
    },
  };
}
