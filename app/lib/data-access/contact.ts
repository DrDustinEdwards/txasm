import { desc, eq } from "drizzle-orm";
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

    async list(actor: Actor) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      return db.select().from(schema.contactMessage).orderBy(desc(schema.contactMessage.createdAt));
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
