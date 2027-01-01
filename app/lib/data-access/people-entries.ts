// The printed rows matching reads (people-match.ts), each as an entry: its name, and the institution printed beside it.
// Officers, award recipients, mentors and rows of who served; abstract authors; and the lines of the membership list.
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { DB } from "./core";
import { LINKABLE_STATUSES } from "./people-coauthors";
import { normalizeName } from "./people-names";
import { onFile } from "./people-find";
import { inRealMeeting } from "./real-only";
import { announced } from "./program-model";

export type Source =
  | "officer"
  | "award"
  | "mentor"
  | "author"
  | "served"
  | "speaker"
  | "moderator"
  | "member";

export interface Entry {
  source: Source;
  id: string;
  name: string;
  key: string;
  institution: string; // the school it reads as, for comparing: the matcher fills it in
  printedInstitution: string; // as printed, for the person's institution
  /** A mentor field that names several people ("A/B", "A and B"): never matched, only reported. */
  several?: boolean;
  /** The address printed beside the name (the membership list's): its school is evidence when the line names none. */
  email?: string;
}

// What separates two people in one printed mentor field: "Garsin/Lorenz", "Mak and Romeo", "A & B", "A; B".
const SEVERAL_PEOPLE = /[/&;]|\sand\s/i;

function entry(
  source: Source,
  id: string,
  name: string | null,
  institution: string | null,
): Entry | null {
  const trimmed = (name ?? "").trim();
  const key = normalizeName(trimmed);
  if (!key) return null;
  return {
    source,
    id,
    name: trimmed,
    key,
    institution: "",
    printedInstitution: (institution ?? "").trim(),
    ...(source === "mentor" && SEVERAL_PEOPLE.test(trimmed) ? { several: true } : {}),
  };
}

export async function officerEntries(db: DB): Promise<Entry[]> {
  const officers = await db
    .select({
      id: schema.branchOfficer.id,
      name: schema.branchOfficer.name,
      institution: schema.branchOfficer.affiliation,
    })
    .from(schema.branchOfficer)
    .where(isNull(schema.branchOfficer.personId));
  const awards = await db
    .select({
      id: schema.awardRecipient.id,
      name: schema.awardRecipient.personName,
      institution: schema.awardRecipient.institution,
      mentor: schema.awardRecipient.mentor,
      personId: schema.awardRecipient.personId,
      mentorPersonId: schema.awardRecipient.mentorPersonId,
    })
    .from(schema.awardRecipient)
    .where(inRealMeeting(schema.awardRecipient.editionId));
  // Rows of who served at a meeting (meeting_role) that no email linked, and the program's speakers and moderators.
  const { invitedSpeaker: speaker, programSession: session } = schema;
  const [served, speakers, moderators] = await Promise.all([
    db
      .select({
        id: schema.meetingRole.id,
        name: schema.meetingRole.name,
        institution: schema.meetingRole.institution,
      })
      .from(schema.meetingRole)
      .where(and(inRealMeeting(schema.meetingRole.editionId), isNull(schema.meetingRole.personId))),
    db
      .select({ id: speaker.id, name: speaker.name, institution: speaker.affiliation })
      .from(speaker)
      .where(unlinkedSpeakers),
    db.select({ id: session.id, name: session.moderator }).from(session).where(unlinkedModerators),
  ]);
  const out: (Entry | null)[] = [];
  for (const r of served) out.push(entry("served", r.id, r.name, r.institution));
  for (const r of speakers) out.push(entry("speaker", r.id, r.name, r.institution));
  for (const r of moderators) out.push(entry("moderator", r.id, r.name, null));
  for (const r of officers) out.push(entry("officer", r.id, r.name, r.institution));
  for (const r of awards) {
    if (!r.personId) out.push(entry("award", r.id, r.name, r.institution));
    // A mentor is usually at the student's institution: that is the evidence a mentor's name matches the right person.
    if (!r.mentorPersonId) out.push(entry("mentor", r.id, r.mentor, r.institution));
  }
  return out.filter((e): e is Entry => e !== null);
}

/** The speakers and moderators the program names that point at no person yet. One only invited or declined is left out. */
const unlinkedSpeakers = and(
  inRealMeeting(schema.invitedSpeaker.editionId),
  isNull(schema.invitedSpeaker.personId),
  announced(schema.invitedSpeaker.invitation),
);
const unlinkedModerators = and(
  inRealMeeting(schema.programSession.editionId),
  isNull(schema.programSession.moderatorPersonId),
  isNotNull(schema.programSession.moderator),
  announced(schema.programSession.moderatorInvitation),
);

/** Every name on a row of who served, a speaker or a moderator that points at no person: one read, for counting. */
export const unlinkedServedNames = (db: DB) =>
  db
    .select({ name: schema.meetingRole.name })
    .from(schema.meetingRole)
    .where(and(inRealMeeting(schema.meetingRole.editionId), isNull(schema.meetingRole.personId)))
    .union(
      db
        .select({ name: schema.invitedSpeaker.name })
        .from(schema.invitedSpeaker)
        .where(unlinkedSpeakers),
    )
    .union(
      db
        .select({ name: sql<string>`${schema.programSession.moderator}` })
        .from(schema.programSession)
        .where(unlinkedModerators),
    );

// An author's institution is the first affiliation printed for them.
export async function authorEntries(db: DB): Promise<Entry[]> {
  const authors = await db
    .select({
      id: schema.author.id,
      firstName: schema.author.firstName,
      lastName: schema.author.lastName,
    })
    .from(schema.author)
    .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
    .where(
      and(
        inRealMeeting(schema.abstract.editionId),
        isNull(schema.author.personId),
        inArray(schema.abstract.status, LINKABLE_STATUSES),
      ),
    );
  const affiliations = await db
    .select({
      authorId: schema.authorAffiliation.authorId,
      institution: schema.affiliation.institution,
      ordinal: schema.affiliation.ordinal,
    })
    .from(schema.authorAffiliation)
    .innerJoin(
      schema.affiliation,
      eq(schema.affiliation.id, schema.authorAffiliation.affiliationId),
    )
    .innerJoin(schema.author, eq(schema.author.id, schema.authorAffiliation.authorId))
    .innerJoin(schema.abstract, eq(schema.abstract.id, schema.author.abstractId))
    .where(and(isNull(schema.author.personId), inArray(schema.abstract.status, LINKABLE_STATUSES)))
    .orderBy(asc(schema.affiliation.ordinal));
  const first = new Map<string, string>();
  for (const a of affiliations) if (!first.has(a.authorId)) first.set(a.authorId, a.institution);
  return authors
    .map((a) => entry("author", a.id, `${a.firstName} ${a.lastName}`, first.get(a.id) ?? null))
    .filter((e): e is Entry => e !== null);
}

/**
 * The lines of the branch's membership list (membership rows of kind "list") not yet loaded and whose address no person has: an
 * address on file decides the person by itself (member-list.ts), so only the rest are matched by name and school.
 */
export function waitingLines(db: DB) {
  return db
    .select({
      id: schema.membership.id,
      given: sql<string>`${schema.membership.givenName}`,
      family: sql<string>`${schema.membership.familyName}`,
      affiliation: schema.membership.affiliation,
      email: sql<string>`${schema.membership.email}`,
    })
    .from(schema.membership)
    .leftJoin(
      schema.personEmail,
      and(eq(schema.personEmail.email, schema.membership.email), onFile),
    )
    .where(
      and(
        eq(schema.membership.kind, "list"),
        isNull(schema.membership.personId),
        isNull(schema.personEmail.id),
      ),
    );
}

export async function memberEntries(db: DB): Promise<Entry[]> {
  return (await waitingLines(db))
    .map((r): Entry | null => {
      const e = entry("member", r.id, `${r.given} ${r.family}`, r.affiliation);
      return e ? { ...e, email: r.email } : null;
    })
    .filter((e): e is Entry => e !== null);
}
