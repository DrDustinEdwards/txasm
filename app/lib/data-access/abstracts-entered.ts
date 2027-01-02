import { and, desc, eq, isNotNull } from "drizzle-orm";
import { isEmail } from "@dustinedwards/site-runtime/email";
import * as schema from "../../db/schema";
import type { FieldError } from "../field-errors";
import {
  type Actor,
  clipText,
  type DB,
  FieldErrors,
  ForbiddenError,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";
import { runBatch } from "@dustinedwards/site-runtime/d1";

const NAME_MAX = 100;

export interface EnteredAuthor {
  firstName: string;
  lastName: string;
  email: string;
}

/** The meeting, unless it is over: organizers enter abstracts before submission opens and after its deadline. */
export async function assertTakesEntries(db: DB, editionId: string) {
  const ed = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
  if (!ed) throw new NotFoundError("meeting not found");
  if (ed.status === "complete" || ed.status === "archived") {
    throw new ValidationError("This meeting is over, so it takes no more abstracts.");
  }
  return ed;
}

/** The account of an address, made here when there is none: only a sign-in from that address opens it. */
export async function accountFor(db: DB, email: string, name: string): Promise<string> {
  await db
    .insert(schema.user)
    .values({ id: crypto.randomUUID(), name, email })
    .onConflictDoNothing();
  const account = await db.query.user.findFirst({
    columns: { id: true },
    where: eq(schema.user.email, email),
  });
  if (!account) throw new NotFoundError();
  return account.id;
}

// An abstract an organizer submits for someone who cannot do it on the site. It belongs to the account of the address
// typed (made here when there is none; only a sign-in from that address opens it), and nobody is emailed until it is
// submitted.
export function createAbstractsEntered(db: DB) {
  return {
    /** Starts a draft for someone else, with them as its first author; answers its id. */
    async createFor(actor: Actor, editionId: string, input: EnteredAuthor): Promise<string> {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      await assertTakesEntries(db, editionId);
      const firstName = clipText(input.firstName, NAME_MAX);
      const lastName = clipText(input.lastName, NAME_MAX);
      const email = input.email.trim().toLowerCase();
      const errors: FieldError[] = [];
      if (!firstName) errors.push({ id: "firstName", text: "Enter a first name." });
      if (!lastName) errors.push({ id: "lastName", text: "Enter a last name." });
      if (!isEmail(email)) errors.push({ id: "email", text: "Enter a valid email address." });
      if (errors.length > 0 || !firstName || !lastName) throw new FieldErrors(errors);

      const authorId = await accountFor(db, email, `${firstName} ${lastName}`);
      if (authorId === actor.userId) {
        throw new FieldErrors([
          { id: "email", text: "This is your own address. Submit your own from My Abstracts." },
        ]);
      }
      const id = crypto.randomUUID();
      await runBatch(db, [
        db.insert(schema.abstract).values({
          id,
          editionId,
          submitterId: authorId,
          enteredById: actor.userId,
          title: "",
          status: "draft",
        }),
        db.insert(schema.author).values({
          abstractId: id,
          userId: authorId,
          firstName,
          lastName,
          email,
          ordinal: 1,
          isPresenting: true,
          isCorresponding: true,
        }),
      ]);
      return id;
    },

    /** The meeting's drafts organizers started and have not submitted. */
    async listEntered(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      return db
        .select({
          id: schema.abstract.id,
          title: schema.abstract.title,
          name: schema.user.name,
          email: schema.user.email,
          updatedAt: schema.abstract.updatedAt,
        })
        .from(schema.abstract)
        .innerJoin(schema.user, eq(schema.user.id, schema.abstract.submitterId))
        .where(
          and(
            eq(schema.abstract.editionId, editionId),
            eq(schema.abstract.status, "draft"),
            isNotNull(schema.abstract.enteredById),
          ),
        )
        .orderBy(desc(schema.abstract.updatedAt));
    },
  };
}
