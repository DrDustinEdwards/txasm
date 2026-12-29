import { and, asc, count, desc, eq, isNotNull, isNull, or } from "drizzle-orm";
import { likeContains } from "@dustinedwards/site-runtime/d1";
import { isEmail } from "@dustinedwards/site-runtime/email";
import { logEvent } from "@dustinedwards/site-runtime/log";
import { CONTACT_MESSAGE_MAX, CONTACT_NAME_MAX } from "../contact-limits";
import type { FieldError } from "../field-errors";
import * as schema from "../../db/schema";
import {
  clampSearchTerm,
  firstOrNotFound,
  type Actor,
  type DB,
  FieldErrors,
  ForbiddenError,
  can,
} from "./core";

const MESSAGES_PER_PAGE = 25;

// The fields as a visitor typed them, trimmed and checked; a refusal names every field in error at once (ids of the page's fields).
export function checkContactMessage(input: { name: string; email: string; message: string }) {
  const name = input.name.trim();
  const email = input.email.trim();
  const message = input.message.trim();
  const errors: FieldError[] = [];
  if (!name) errors.push({ id: "contact-name", text: "Enter your name." });
  else if (name.length > CONTACT_NAME_MAX) {
    errors.push({ id: "contact-name", text: "That name is too long." });
  }
  if (!isEmail(email)) errors.push({ id: "contact-email", text: "Enter a valid email address." });
  if (!message) errors.push({ id: "contact-message", text: "Write a message." });
  else if (message.length > CONTACT_MESSAGE_MAX) {
    errors.push({
      id: "contact-message",
      text: `Keep the message under ${CONTACT_MESSAGE_MAX} characters.`,
    });
  }
  if (errors.length > 0) throw new FieldErrors(errors);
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

    /** One page, newest first (only those not yet handled when `waiting`). Asks for one more than `limit` so the caller knows whether an older page exists. */
    async list(actor: Actor, { limit = MESSAGES_PER_PAGE, offset = 0, waiting = false } = {}) {
      if (!can(actor, "messages")) throw new ForbiddenError();
      const size = Math.min(Math.max(Math.trunc(limit) || MESSAGES_PER_PAGE, 1), 100);
      const rows = await db
        .select()
        .from(schema.contactMessage)
        .where(waiting ? isNull(schema.contactMessage.handledAt) : undefined)
        .orderBy(desc(schema.contactMessage.createdAt), desc(schema.contactMessage.id))
        .limit(size + 1)
        .offset(Math.max(Math.trunc(offset) || 0, 0));
      return { rows: rows.slice(0, size), more: rows.length > size };
    },

    /**
     * One page of the Messages table: a search over the name, email and message, the Waiting / Handled filter and a
     * sort, each worked out in SQL. `counts` is what each filter would show with the search kept.
     */
    async page(
      actor: Actor,
      options: {
        q: string;
        show: "all" | "waiting" | "handled";
        sort: "received" | "from" | "status";
        dir: "asc" | "desc";
        limit: number;
        offset: number;
      },
    ) {
      if (!can(actor, "messages")) throw new ForbiddenError();
      const term = clampSearchTerm(options.q).trim();
      const t = schema.contactMessage;
      const found = term
        ? or(likeContains(t.name, term), likeContains(t.email, term), likeContains(t.message, term))
        : undefined;
      const shows = {
        all: undefined,
        waiting: isNull(t.handledAt),
        handled: isNotNull(t.handledAt),
      };
      const order = options.dir === "desc" ? desc : asc;
      const sorted = {
        received: [order(t.createdAt), order(t.id)],
        from: [order(t.name), desc(t.createdAt)],
        status: [order(t.handledAt), desc(t.createdAt)],
      }[options.sort];
      const countOf = async (show: keyof typeof shows) => {
        const [row] = await db.select({ n: count() }).from(t).where(and(found, shows[show]));
        return row?.n ?? 0;
      };
      const [all, waiting, handled] = await Promise.all([
        countOf("all"),
        countOf("waiting"),
        countOf("handled"),
      ]);
      const rows = await db
        .select()
        .from(t)
        .where(and(found, shows[options.show]))
        .orderBy(...sorted)
        .limit(Math.min(Math.max(options.limit, 1), 100))
        .offset(Math.max(options.offset, 0));
      return {
        rows,
        total: { all, waiting, handled }[options.show],
        counts: { all, waiting, handled },
      };
    },

    /** Marks each of the given messages handled; a message already handled keeps its first time. */
    async markManyHandled(actor: Actor, ids: string[]) {
      if (!can(actor, "messages")) throw new ForbiddenError();
      let done = 0;
      for (const id of ids.slice(0, 200)) {
        const rows = await db
          .update(schema.contactMessage)
          .set({ handledAt: new Date(), handledById: actor.userId })
          .where(and(eq(schema.contactMessage.id, id), isNull(schema.contactMessage.handledAt)))
          .returning({ id: schema.contactMessage.id });
        done += rows.length;
      }
      return done;
    },

    async markHandled(actor: Actor, id: string) {
      if (!can(actor, "messages")) throw new ForbiddenError();
      // Whoever handled it first stays on the record: a second press changes nothing.
      const [handled] = await db
        .update(schema.contactMessage)
        .set({ handledAt: new Date(), handledById: actor.userId })
        .where(and(eq(schema.contactMessage.id, id), isNull(schema.contactMessage.handledAt)))
        .returning({ id: schema.contactMessage.id });
      if (handled) return;
      await firstOrNotFound(
        db
          .select({ id: schema.contactMessage.id })
          .from(schema.contactMessage)
          .where(eq(schema.contactMessage.id, id)),
      );
    },
  };
}
