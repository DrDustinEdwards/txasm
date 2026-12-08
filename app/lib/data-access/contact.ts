import { count, desc, eq, isNull } from "drizzle-orm";
import { isEmail } from "@dustinedwards/site-runtime/email";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { CONTACT_MESSAGE_MAX, CONTACT_NAME_MAX } from "../contact-limits";
import * as schema from "../../db/schema";
import {
  type Actor,
  type DB,
  ForbiddenError,
  isAdmin,
  NotFoundError,
  ValidationError,
} from "./core";

export const MESSAGES_PER_PAGE = 25;

// The fields as a visitor typed them, trimmed and checked; a refusal is the words to show.
export function checkContactMessage(input: { name: string; email: string; message: string }) {
  const name = input.name.trim();
  const email = input.email.trim();
  const message = input.message.trim();
  if (!name) throw new ValidationError("Enter your name.");
  if (name.length > CONTACT_NAME_MAX) throw new ValidationError("That name is too long.");
  if (!isEmail(email)) throw new ValidationError("Enter a valid email address.");
  if (!message) throw new ValidationError("Write a message.");
  if (message.length > CONTACT_MESSAGE_MAX) {
    throw new ValidationError(`Keep the message under ${CONTACT_MESSAGE_MAX} characters.`);
  }
  return { name, email, message };
}

// The contact form's messages. Anyone may leave one; only an admin reads or closes them. The log line names the
// message's id and nothing the visitor wrote.
export function createContactMessages(db: DB) {
  return {
    async submit(input: { name: string; email: string; message: string }) {
      const [row] = await db
        .insert(schema.contactMessage)
        .values(checkContactMessage(input))
        .returning();
      logEvent("contact_message_stored", { id: row.id });
      return row;
    },

    /** One page, newest first. Asks for one more than `limit` so the caller knows whether an older page exists. */
    async list(actor: Actor, { limit = MESSAGES_PER_PAGE, offset = 0 } = {}) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const size = Math.min(Math.max(Math.trunc(limit) || MESSAGES_PER_PAGE, 1), 100);
      const rows = await db
        .select()
        .from(schema.contactMessage)
        .orderBy(desc(schema.contactMessage.createdAt), desc(schema.contactMessage.id))
        .limit(size + 1)
        .offset(Math.max(Math.trunc(offset) || 0, 0));
      return { rows: rows.slice(0, size), more: rows.length > size };
    },

    /** How many messages wait for an answer, whatever page is shown. */
    async waiting(actor: Actor) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const [row] = await db
        .select({ n: count() })
        .from(schema.contactMessage)
        .where(isNull(schema.contactMessage.handledAt));
      return row?.n ?? 0;
    },

    async markHandled(actor: Actor, id: string) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const [row] = await db
        .update(schema.contactMessage)
        .set({ handledAt: new Date(), handledById: actor.userId })
        .where(eq(schema.contactMessage.id, id))
        .returning({ id: schema.contactMessage.id });
      if (!row) throw new NotFoundError();
    },
  };
}
