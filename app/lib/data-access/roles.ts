import { and, asc, eq, inArray } from "drizzle-orm";
import * as schema from "../../db/schema";
import {
  type Actor,
  type DB,
  ForbiddenError,
  givesRoles,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";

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
// sign-in, or by an organizer who enters an abstract for someone (abstracts-entered.ts), so a grant can reach an
// account nobody has signed in to yet: it is used only by whoever signs in with that address.
export function createRoles(db: DB) {
  return {
    async listForEdition(actor: Actor, editionId: string) {
      if (!givesRoles(actor, editionId)) throw new ForbiddenError();
      return db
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
    },

    // A meeting's chairs as its public Registration page names them, its organizers: in the Roles page's order, by
    // address. No actor: anyone may read the page.
    async listOrganizers(editionId: string) {
      return db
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
    },

    // The people who hold an active reviewer grant for the meeting, for the chair who assigns them. A chair reads this and
    // nothing else of the roster: the rest of it stays with the admins.
    async listReviewersForEdition(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      return db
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
    },

    async grant(
      actor: Actor,
      input: RoleGrantInput,
    ): Promise<{ userId: string; role: GrantableRole }> {
      if (!givesRoles(actor, input.editionId)) throw new ForbiddenError();
      const { role } = input;
      assertGrantable(role);
      const email = input.email.trim().toLowerCase();
      if (!email) throw new ValidationError("Enter an email address.");

      const person = await db.query.user.findFirst({
        where: eq(schema.user.email, email),
      });
      if (!person) {
        throw new NotFoundError(
          "No account with that email yet. Ask the person to sign in once first, then grant the role.",
        );
      }

      if (input.editionId) {
        const edition = await db.query.edition.findFirst({
          columns: { id: true },
          where: eq(schema.edition.id, input.editionId),
        });
        if (!edition) throw new NotFoundError("meeting not found");
      }

      await db
        .insert(schema.roleGrant)
        .values({
          userId: person.id,
          role,
          editionId: input.editionId,
          grantedById: actor.userId,
        })
        .onConflictDoUpdate({
          target: [schema.roleGrant.userId, schema.roleGrant.role, schema.roleGrant.editionId],
          set: { status: "active", grantedById: actor.userId },
        });

      return { userId: person.id, role };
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
