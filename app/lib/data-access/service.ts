import { and, asc, desc, eq, inArray } from "drizzle-orm";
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

/** The meetings a person served at, newest first, for their record. */
export function meetingRolesOf(db: DB, personId: string) {
  return db
    .select({
      id: schema.meetingRole.id,
      role: schema.meetingRole.role,
      name: schema.meetingRole.name,
      note: schema.meetingRole.note,
      meeting: schema.edition.name,
      year: schema.edition.year,
    })
    .from(schema.meetingRole)
    .innerJoin(schema.edition, eq(schema.edition.id, schema.meetingRole.editionId))
    .where(and(realMeeting, eq(schema.meetingRole.personId, personId)))
    .orderBy(desc(schema.edition.year), asc(schema.meetingRole.sortOrder));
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
      if (!isAdmin(actor)) return rows.map((row) => ({ ...row, access: none }));

      const grants = await roles.listForEdition(actor, editionId);
      const held = new Set(grants.map((g) => `${g.role}:${g.email}`));
      const emails = [
        ...new Set(rows.filter((row) => ROLE_GRANTS[row.role]).flatMap((row) => row.email ?? [])),
      ];
      const accounts = new Set<string>();
      for (let i = 0; i < emails.length; i += 80) {
        const users = await db
          .select({ email: schema.user.email })
          .from(schema.user)
          .where(inArray(schema.user.email, emails.slice(i, i + 80)));
        for (const u of users) accounts.add(u.email);
      }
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
     * name reads the same, and is unlinked when the name changes, since it may now be someone else.
     */
    async update(actor: Actor, id: string, input: MeetingRoleInput) {
      const row = await mustManage(actor, id);
      const values = clean(input);
      // While the row's access is on, the address says which account holds it: only an admin may change it.
      if (row.grantedUserId && (values.email ?? null) !== (row.email ?? null) && !isAdmin(actor)) {
        throw new ForbiddenError();
      }
      const byEmail = values.email ? await personIdForEmail(db, values.email) : null;
      const sameName = sameNameKey(values.name, row.name);
      const [updated] = await db
        .update(schema.meetingRole)
        .set({ ...values, personId: byEmail ?? (sameName ? row.personId : null) })
        .where(eq(schema.meetingRole.id, id))
        .returning();
      return updated;
    },

    async remove(actor: Actor, id: string) {
      const row = await mustManage(actor, id);
      // The access the row gave goes with it: the row is the only place that shows it, so it is taken away first. Only an
      // admin may take access away.
      const role = ROLE_GRANTS[row.role];
      if (row.grantedUserId && role) {
        if (!isAdmin(actor)) {
          throw new ValidationError(
            "This person has access to the meeting. An admin has to switch it off before the row is removed.",
          );
        }
        await roles.revoke(actor, {
          editionId: row.editionId,
          role,
          userId: row.grantedUserId,
        });
      }
      await db.delete(schema.meetingRole).where(eq(schema.meetingRole.id, id));
    },

    /**
     * Gives or takes away the access a row's role carries, for the account under the row's email. The grant itself
     * is ./roles' to make and to refuse: this only says which one.
     */
    async setAccess(actor: Actor, id: string, on: boolean) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const row = await mustManage(actor, id);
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
      // The account that was granted it, even if the row's email was edited since; a row switched on before this
      // was recorded falls back to the account under its email.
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
