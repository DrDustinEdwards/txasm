import { and, asc, eq, isNotNull } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import { isEmail } from "@dustinedwards/site-runtime/email";
import * as schema from "../../db/schema";
import { MEETING_ROLES, type MeetingRole } from "../vocab";
import {
  firstOrNotFound,
  type Actor,
  type DB,
  ForbiddenError,
  isAdmin,
  isChair,
  ValidationError,
} from "./core";
import { personIdForEmail } from "./people-find";
import { announced } from "./program-model";
import { sameName as sameNameKey } from "./people-names";
import { createRoles, type GrantableRole } from "./roles";
import { realMeeting } from "./real-only";

// Who served at a meeting. These rows are the record of service; what an account may do stays in role_grant and is
// only ever changed through ./roles. A row's name is kept as typed and gains a pointer to its person.

export interface MeetingRoleInput {
  role: MeetingRole;
  name: string;
  institution?: string | null;
  note?: string | null;
  email?: string | null;
  sortOrder?: number;
}

// The access a kind of service carries.
const ROLE_GRANTS: Partial<Record<MeetingRole, GrantableRole>> = {
  program_chair: "chair",
  reviewer: "reviewer",
  judge: "judge",
};

/** Where a row's person stands with the access its role carries; only an admin is told. */
type Access =
  | { grant: GrantableRole; state: "noEmail" | "noAccount" | "off" | "on" }
  | { grant: null; state: null };

const text = (value: string | null | undefined, max = 200) =>
  (value ?? "").trim().slice(0, max) || null;

function clean(input: MeetingRoleInput) {
  if (!MEETING_ROLES.includes(input.role)) throw new ValidationError("Choose a role.");
  const name = text(input.name);
  if (!name) throw new ValidationError("Enter the name as it should be printed.");
  const email = text(input.email)?.toLowerCase() ?? null;
  if (email && !isEmail(email)) {
    throw new ValidationError("Enter a valid email address, or leave it empty.");
  }
  const sortOrder = input.sortOrder ?? 0;
  if (!Number.isInteger(sortOrder)) throw new ValidationError("Order must be a whole number.");
  return {
    role: input.role,
    name,
    institution: text(input.institution),
    note: text(input.note, 300),
    email,
    sortOrder,
  };
}

/**
 * The person for a speaker's or a moderator's entry: the one on file with the address given, else the one the entry had
 * while its name reads the same. An entry with neither is matched by name and school (./people-match).
 */
export async function entryPerson(
  db: DB,
  email: string | null | undefined,
  name: string | null,
  was?: { name: string | null; personId: string | null },
): Promise<string | null> {
  if (!name) {
    if (email?.trim())
      throw new ValidationError("Enter the name that goes with that email address.");
    return null;
  }
  if (email?.trim()) {
    const personId = await personIdForEmail(db, email);
    if (!personId) throw new ValidationError("No person on file has that email address.");
    return personId;
  }
  return was && sameNameKey(name, was.name ?? "") ? was.personId : null;
}

/**
 * Who served, among these people: the Who Served rows, and the speakers and moderators the program names, which are
 * entered there only. A speaker or moderator with a Who Served row of the same kind at that meeting is listed once.
 */
export async function servedBy(db: DB, personIds: string[]) {
  const { meetingRole, invitedSpeaker: speaker, programSession: session, edition } = schema;
  const meeting = {
    editionId: edition.id,
    slug: edition.slug,
    meeting: edition.name,
    startsAt: edition.meetingStartsAt,
    year: edition.year,
    season: edition.season,
    status: edition.status,
  };
  const [rows, speakers, moderators] = await Promise.all([
    db
      .select({
        ...meeting,
        id: meetingRole.id,
        role: meetingRole.role,
        name: meetingRole.name,
        note: meetingRole.note,
      })
      .from(meetingRole)
      .innerJoin(edition, eq(edition.id, meetingRole.editionId))
      .where(and(realMeeting, inList(meetingRole.personId, personIds)))
      .orderBy(asc(meetingRole.sortOrder)),
    db
      .select({ ...meeting, id: speaker.id, name: speaker.name, note: speaker.talkTitle })
      .from(speaker)
      .innerJoin(edition, eq(edition.id, speaker.editionId))
      .where(and(realMeeting, inList(speaker.personId, personIds), announced(speaker.invitation))),
    db
      .select({ ...meeting, id: session.id, name: session.moderator, note: session.title })
      .from(session)
      .innerJoin(edition, eq(edition.id, session.editionId))
      .where(
        and(
          realMeeting,
          isNotNull(session.moderator),
          inList(session.moderatorPersonId, personIds),
          announced(session.moderatorInvitation),
        ),
      ),
  ]);
  const listed = new Set(rows.map((row) => `${row.role} ${row.editionId}`));
  const programmed = [
    ...speakers.map((row) => ({ ...row, role: "speaker" as const })),
    ...moderators.map((row) => ({ ...row, role: "moderator" as const, name: row.name! })),
  ].filter((row) => !listed.has(`${row.role} ${row.editionId}`));
  return [...rows, ...programmed].sort((a, b) => b.year - a.year);
}

/** The meetings a person served at, newest first, for their record. */
export async function meetingRolesOf(db: DB, personId: string) {
  const rows = await servedBy(db, [personId]);
  return rows.map(({ id, role, name, note, meeting, year }) => ({
    id,
    role,
    name,
    note,
    meeting,
    year,
  }));
}

export function createMeetingRoles(db: DB) {
  const roles = createRoles(db);

  const mustManage = async (actor: Actor, id: string) => {
    const row = await firstOrNotFound(
      db.select().from(schema.meetingRole).where(eq(schema.meetingRole.id, id)),
    );
    if (!isChair(actor, row.editionId)) throw new ForbiddenError();
    return row;
  };

  // The access a row gave goes before the row stops saying who holds it (removed, or its role or address changed).
  const endAccess = async (actor: Actor, row: typeof schema.meetingRole.$inferSelect) => {
    const role = ROLE_GRANTS[row.role];
    if (!row.grantedUserId || !role) return;
    if (!isAdmin(actor)) {
      throw new ValidationError(
        "This person has access to the meeting. An admin has to switch it off first.",
      );
    }
    await roles.revoke(actor, { editionId: row.editionId, role, userId: row.grantedUserId });
  };

  return {
    /** The meeting's rows in role order. An admin also sees, per row, where the access its role carries stands. */
    async listForEdition(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const found = await db
        .select()
        .from(schema.meetingRole)
        .where(eq(schema.meetingRole.editionId, editionId))
        .orderBy(asc(schema.meetingRole.sortOrder), asc(schema.meetingRole.name));
      const rows = found.sort(
        (a, b) => MEETING_ROLES.indexOf(a.role) - MEETING_ROLES.indexOf(b.role),
      );
      const none: Access = { grant: null, state: null };
      // Accounts and grants are the admins' to see (./roles), so a chair gets the rows alone.
      if (!isAdmin(actor))
        return rows.map((row) => ({ ...row, grantedUserId: null, access: none }));

      const emails = [
        ...new Set(rows.filter((row) => ROLE_GRANTS[row.role]).flatMap((row) => row.email ?? [])),
      ];
      const [grants, users] = await Promise.all([
        roles.listForEdition(actor, editionId),
        db
          .select({ email: schema.user.email })
          .from(schema.user)
          .where(inList(schema.user.email, emails)),
      ]);
      const held = new Set(grants.map((g) => `${g.role}:${g.email}`));
      const accounts = new Set(users.map((u) => u.email));
      return rows.map((row) => {
        const grant = ROLE_GRANTS[row.role];
        if (!grant) return { ...row, access: none };
        const state = !row.email
          ? ("noEmail" as const)
          : !accounts.has(row.email)
            ? ("noAccount" as const)
            : held.has(`${grant}:${row.email}`)
              ? ("on" as const)
              : ("off" as const);
        const access: Access = { grant, state };
        return { ...row, access };
      });
    },

    async create(actor: Actor, editionId: string, input: MeetingRoleInput) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const values = clean(input);
      const personId = values.email ? await personIdForEmail(db, values.email) : null;
      const [created] = await db
        .insert(schema.meetingRole)
        .values({ editionId, ...values, personId })
        .returning();
      return created;
    },

    /**
     * An address on file for a person links the row to them. Otherwise the row keeps the person it had while its
     * name reads the same, and is unlinked when the name changes, since it may now be someone else. A new address or a
     * role with other access ends the access the row gave.
     */
    async update(actor: Actor, id: string, input: MeetingRoleInput) {
      const row = await mustManage(actor, id);
      const values = clean(input);
      const moved =
        values.email !== row.email || ROLE_GRANTS[values.role] !== ROLE_GRANTS[row.role];
      if (moved) await endAccess(actor, row);
      const byEmail = values.email ? await personIdForEmail(db, values.email) : null;
      const sameName = sameNameKey(values.name, row.name);
      const [updated] = await db
        .update(schema.meetingRole)
        .set({
          ...values,
          personId: byEmail ?? (sameName ? row.personId : null),
          ...(moved ? { grantedUserId: null } : {}),
        })
        .where(eq(schema.meetingRole.id, id))
        .returning();
      return updated;
    },

    async remove(actor: Actor, id: string) {
      const row = await mustManage(actor, id);
      await endAccess(actor, row);
      await db.delete(schema.meetingRole).where(eq(schema.meetingRole.id, id));
    },

    /**
     * Gives or takes away the access a row's role carries, for the account under the row's email. The grant itself
     * is ./roles' to make and to refuse: this only says which one.
     */
    async setAccess(actor: Actor, id: string, on: boolean, seen?: { email: string; role: string }) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const row = await mustManage(actor, id);
      // The button named an account and an access: the row may have been changed since the page showed it.
      if (seen && (seen.email !== (row.email ?? "") || seen.role !== row.role)) {
        throw new ValidationError("This entry has changed since the page opened. Reload the page.");
      }
      const role = ROLE_GRANTS[row.role];
      if (!role) throw new ValidationError("That role carries no access on this site.");
      if (!row.email) throw new ValidationError("Add this person's email first.");
      const target = { editionId: row.editionId, role };
      if (on) {
        const { userId } = await roles.grant(actor, { ...target, email: row.email });
        await db
          .update(schema.meetingRole)
          .set({ grantedUserId: userId })
          .where(eq(schema.meetingRole.id, id));
        return;
      }
      // The account that was granted it; a row switched on before this was recorded falls back to its email's account.
      const userId =
        row.grantedUserId ??
        (
          await db
            .select({ id: schema.user.id })
            .from(schema.user)
            .where(eq(schema.user.email, row.email))
        )[0]?.id;
      if (userId) await roles.revoke(actor, { ...target, userId });
      await db
        .update(schema.meetingRole)
        .set({ grantedUserId: null })
        .where(eq(schema.meetingRole.id, id));
    },
  };
}
