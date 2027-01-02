import { and, asc, desc, eq, inArray, isNull, notLike, or, sql } from "drizzle-orm";
import { likeContains } from "@dustinedwards/site-runtime/d1";
import { isEmail } from "@dustinedwards/site-runtime/email";
import * as schema from "../../db/schema";
import {
  type Actor,
  clampSearchTerm,
  type DB,
  ForbiddenError,
  givesRoles,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";
import { accountFor } from "./abstracts-entered";
import { onFile, personsByAddress, withNames } from "./people-find";

/** How many matches the Roles page's person search offers. */
const PEOPLE_MATCHES = 8;

export const GRANTABLE_ROLES = ["chair", "reviewer", "judge"] as const;
export type GrantableRole = (typeof GRANTABLE_ROLES)[number];

function assertGrantable(role: string): asserts role is GrantableRole {
  if (!(GRANTABLE_ROLES as readonly string[]).includes(role)) {
    throw new ValidationError("Role must be chair, reviewer, or judge.");
  }
}

// The role is checked here, the one place that decides what may be granted: a form posts any text.
export interface RoleGrantInput {
  editionId: string;
  email: string;
  role: string;
}

export interface RoleRevokeInput {
  editionId: string;
  userId: string;
  role: string;
}

// Roles: admins grant and revoke chair, reviewer and judge per meeting, and a test meeting's chairs do in it. admin itself
// is not grantable here; it is the ADMIN_EMAIL and CO_OWNER_EMAILS roster (getActor). An account is made on first
// sign-in, by an organizer who enters an abstract for someone, or by a grant (accountFor), so a role can be given to
// someone who has not signed in: it is used only by whoever signs in with that address.
export function createRoles(db: DB) {
  return {
    async listForEdition(actor: Actor, editionId: string) {
      if (!givesRoles(actor, editionId)) throw new ForbiddenError();
      const rows = await db
        .select({
          userId: schema.roleGrant.userId,
          role: schema.roleGrant.role,
          name: schema.user.name,
          email: schema.user.email,
          createdAt: schema.roleGrant.createdAt,
        })
        .from(schema.roleGrant)
        .innerJoin(schema.user, eq(schema.roleGrant.userId, schema.user.id))
        .where(
          and(
            eq(schema.roleGrant.editionId, editionId),
            eq(schema.roleGrant.status, "active"),
            inArray(schema.roleGrant.role, [...GRANTABLE_ROLES]),
          ),
        )
        .orderBy(asc(schema.roleGrant.role), asc(schema.user.email));
      return withNames(db, rows);
    },

    // The Roles page's search for whom to give a role: accounts and person records whose name or address holds the
    // words, each with an address to give it to. For a role giver only, as the page is.
    async findPeople(actor: Actor, editionId: string, query: string) {
      if (!givesRoles(actor, editionId)) throw new ForbiddenError();
      const term = clampSearchTerm(query);
      if (term.length < 2) return [];
      const [accounts, records] = await Promise.all([
        db
          .select({ name: schema.user.name, email: schema.user.email })
          .from(schema.user)
          .where(
            and(
              notLike(schema.user.email, "%@deleted.invalid"),
              or(likeContains(schema.user.name, term), likeContains(schema.user.email, term)),
            ),
          )
          .orderBy(asc(schema.user.email))
          .limit(PEOPLE_MATCHES),
        db
          .select({
            id: schema.person.id,
            name: schema.person.displayName,
            school: schema.person.institution,
            email: schema.personEmail.email,
          })
          .from(schema.personEmail)
          .innerJoin(schema.person, eq(schema.person.id, schema.personEmail.personId))
          .leftJoin(schema.user, eq(schema.user.email, schema.personEmail.email))
          .where(
            and(
              onFile,
              isNull(schema.person.mergedIntoId),
              or(
                likeContains(schema.person.displayName, term),
                likeContains(schema.personEmail.email, term),
                inArray(
                  schema.person.id,
                  db
                    .select({ id: schema.personName.personId })
                    .from(schema.personName)
                    .where(likeContains(schema.personName.name, term)),
                ),
              ),
            ),
          )
          // One address a person: the one they sign in with, else the preferred one.
          .orderBy(
            asc(schema.person.displayName),
            asc(sql`${schema.user.id} is null`),
            desc(schema.personEmail.preferred),
            desc(schema.personEmail.verified),
          )
          .limit(PEOPLE_MATCHES * 5),
      ]);
      const known = await personsByAddress(
        db,
        accounts.map((account) => account.email),
      );
      const seen = new Set<string>();
      const found: { name: string | null; school: string | null; email: string }[] = [];
      for (const account of accounts) {
        const record = known.get(account.email);
        if (record) seen.add(record.id);
        found.push({
          name: account.name?.trim() || record?.name || null,
          school: record?.institution ?? null,
          email: account.email,
        });
      }
      for (const { id, ...record } of records) {
        if (seen.has(id) || found.some((p) => p.email === record.email)) continue;
        seen.add(id);
        found.push(record);
      }
      return found.slice(0, PEOPLE_MATCHES);
    },

    // A meeting's chairs as its public Registration page names them, its organizers: in the Roles page's order, by
    // address. No actor: anyone may read the page.
    async listOrganizers(editionId: string) {
      const rows = await db
        .select({ id: schema.user.id, name: schema.user.name, email: schema.user.email })
        .from(schema.roleGrant)
        .innerJoin(schema.user, eq(schema.roleGrant.userId, schema.user.id))
        .where(
          and(
            eq(schema.roleGrant.editionId, editionId),
            eq(schema.roleGrant.status, "active"),
            eq(schema.roleGrant.role, "chair"),
          ),
        )
        .orderBy(asc(schema.user.email));
      return withNames(db, rows);
    },

    // The people who hold an active reviewer grant for the meeting, for the chair who assigns them. A chair reads this and
    // nothing else of the roster: the rest of it stays with the admins.
    async listReviewersForEdition(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const rows = await db
        .select({
          userId: schema.roleGrant.userId,
          name: schema.user.name,
          email: schema.user.email,
        })
        .from(schema.roleGrant)
        .innerJoin(schema.user, eq(schema.roleGrant.userId, schema.user.id))
        .where(
          and(
            eq(schema.roleGrant.editionId, editionId),
            eq(schema.roleGrant.status, "active"),
            eq(schema.roleGrant.role, "reviewer"),
          ),
        )
        .orderBy(asc(schema.user.email));
      return withNames(db, rows);
    },

    async grant(
      actor: Actor,
      input: RoleGrantInput,
    ): Promise<{ userId: string; role: GrantableRole }> {
      if (!givesRoles(actor, input.editionId)) throw new ForbiddenError();
      const { role } = input;
      assertGrantable(role);
      const email = input.email.trim().toLowerCase();
      if (!isEmail(email)) throw new ValidationError("Enter a valid email address.");

      if (input.editionId) {
        const edition = await db.query.edition.findFirst({
          columns: { id: true },
          where: eq(schema.edition.id, input.editionId),
        });
        if (!edition) throw new NotFoundError("meeting not found");
      }
      const userId = await accountFor(db, email, "");

      await db
        .insert(schema.roleGrant)
        .values({
          userId,
          role,
          editionId: input.editionId,
          grantedById: actor.userId,
        })
        .onConflictDoUpdate({
          target: [schema.roleGrant.userId, schema.roleGrant.role, schema.roleGrant.editionId],
          set: { status: "active", grantedById: actor.userId },
        });

      return { userId, role };
    },

    // Delete the grant rather than mark it revoked, so a later grant of the same
    // role reinstates cleanly (a legacy revoked row is made active again). admin grants are never
    // touched here: role is constrained to the grantable roles and the delete is
    // scoped to a single edition.
    async revoke(
      actor: Actor,
      input: RoleRevokeInput,
    ): Promise<{ userId: string; role: GrantableRole }> {
      if (!givesRoles(actor, input.editionId)) throw new ForbiddenError();
      const { role } = input;
      assertGrantable(role);
      if (!input.userId) throw new ValidationError("Choose whose role to remove.");
      await db
        .delete(schema.roleGrant)
        .where(
          and(
            eq(schema.roleGrant.userId, input.userId),
            eq(schema.roleGrant.role, role),
            eq(schema.roleGrant.editionId, input.editionId),
          ),
        );
      return { userId: input.userId, role };
    },
  };
}
