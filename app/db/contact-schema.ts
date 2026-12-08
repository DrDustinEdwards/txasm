import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createdAt, pk, tsMs, user } from "./schema";

// A message from the contact form, kept so none is lost while email is off. handledAt is null until an admin marks it.
export const contactMessage = sqliteTable(
  "contact_message",
  {
    id: pk(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    message: text("message").notNull(),
    createdAt: createdAt(),
    handledAt: tsMs("handled_at"),
    handledById: text("handled_by_id").references(() => user.id),
  },
  (t) => [index("ix_contact_message_created").on(t.createdAt)],
);
