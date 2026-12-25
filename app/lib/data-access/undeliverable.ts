import { type AnyColumn, and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { chunked, inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import type { UndeliverableReason } from "../../db/mail-schema";
import { type Actor, type DB, can, ForbiddenError, NotFoundError } from "./core";
import { mergedGroup, onFile, topPersonId } from "./people-find";

const lower = (email: string) => email.trim().toLowerCase();
/** A stored address as compared here: marks are kept lowercased, so the address it is matched against is read the same way. */
const lowered = (column: AnyColumn) => sql<string>`lower(${column})`;

/** How many addresses one query names, under D1's limit on bound values. */
const ADDRESSES_PER_QUERY = 40;

// The addresses the site stopped mailing because Cloudflare Email Service refuses them: mail to the address hard-bounced
// or was reported as spam. The server marks them (the send path, the weekly suppression read: no acting user, like
// notices.ts); an admin or an officer with the People area reads and clears them.
export function createUndeliverable(db: DB) {
  /** Of `addresses`, the ones the site holds on a person, an account or a registration: the only ones worth a row. */
  async function known(addresses: string[]): Promise<Set<string>> {
    const found = new Set<string>();
    for (const part of chunked(addresses, ADDRESSES_PER_QUERY)) {
      const [people, accounts, registrations] = await Promise.all([
        db
          .select({ email: schema.personEmail.email })
          .from(schema.personEmail)
          .where(inArray(lowered(schema.personEmail.email), part)),
        db
          .select({ email: schema.user.email })
          .from(schema.user)
          .where(inArray(lowered(schema.user.email), part)),
        db
          .select({ email: schema.registration.email })
          .from(schema.registration)
          .where(
            and(
              inArray(lowered(schema.registration.email), part),
              // Its owner deleted their account: nothing is mailed there, so the mark is not made again.
              isNull(schema.registration.accountDeletedAt),
            ),
          ),
      ]);
      for (const row of [...people, ...accounts, ...registrations]) found.add(lower(row.email));
    }
    return found;
  }

  async function markedAmong(addresses: string[]) {
    const rows = [];
    for (const part of chunked(addresses, ADDRESSES_PER_QUERY)) {
      rows.push(
        ...(await db
          .select()
          .from(schema.undeliverableAddress)
          .where(inArray(schema.undeliverableAddress.email, part))),
      );
    }
    return rows;
  }

  return {
    /**
     * Marks `address` undeliverable. A reason already stored is replaced only by a more specific one (a bounce or a
     * complaint over a bare "suppressed"). Returns whether the address was newly marked.
     */
    async mark(address: string, reason: UndeliverableReason): Promise<boolean> {
      const email = lower(address);
      const [existing] = await db
        .select()
        .from(schema.undeliverableAddress)
        .where(eq(schema.undeliverableAddress.email, email));
      if (!existing) {
        const inserted = await db
          .insert(schema.undeliverableAddress)
          .values({ email, reason })
          .onConflictDoNothing()
          .returning({ id: schema.undeliverableAddress.id });
        return inserted.length > 0;
      }
      if (existing.reason === "suppressed" && reason !== "suppressed") {
        await db
          .update(schema.undeliverableAddress)
          .set({ reason })
          .where(eq(schema.undeliverableAddress.id, existing.id));
      }
      return false;
    },

    /** Marks each of `entries` the site holds an address for; the rest of an account-wide list is not stored. Returns how many were newly marked. */
    async markKnown(entries: { email: string; reason: UndeliverableReason }[]): Promise<number> {
      const wanted = new Map(entries.map((e) => [lower(e.email), e.reason]));
      const held = await known([...wanted.keys()]);
      let added = 0;
      for (const email of held) {
        if (await this.mark(email, wanted.get(email) as UndeliverableReason)) added += 1;
      }
      return added;
    },

    /**
     * The address to mail for `address`: itself when it is not marked; otherwise another verified address of the same
     * person that is not marked (the preferred one first); null when there is none. The person is whoever the address
     * is on file for: a record somebody only typed it on gets none of its owner's mail.
     */
    async usable(address: string): Promise<string | null> {
      const email = lower(address);
      const [mine] = await markedAmong([email]);
      if (!mine) return email;
      const [own] = await db
        .select({ personId: schema.personEmail.personId })
        .from(schema.personEmail)
        .where(and(eq(lowered(schema.personEmail.email), email), onFile));
      if (!own) return null;
      const others = await db
        .select({ email: schema.personEmail.email, preferred: schema.personEmail.preferred })
        .from(schema.personEmail)
        .where(
          and(
            inList(
              schema.personEmail.personId,
              await mergedGroup(db, await topPersonId(db, own.personId)),
            ),
            eq(schema.personEmail.verified, true),
            ne(lowered(schema.personEmail.email), email),
          ),
        )
        .orderBy(asc(schema.personEmail.createdAt));
      const blocked = new Set(
        (await markedAmong(others.map((o) => lower(o.email)))).map((m) => m.email),
      );
      const open = others.filter((o) => !blocked.has(lower(o.email)));
      return (open.find((o) => o.preferred) ?? open[0])?.email ?? null;
    },

    /** The marked rows among `addresses`, by address. */
    async among(addresses: string[]) {
      return new Map(
        (await markedAmong(addresses.map(lower))).map((row) => [
          row.email,
          { ...row, reason: row.reason as UndeliverableReason },
        ]),
      );
    },

    /**
     * Clears one mark, once the address works again. Refused without the People area. `lift` runs first with the
     * address, to take it off Cloudflare's suppression list (suppression-sync.server.ts); if it throws, the mark stays,
     * because a mark cleared here while Cloudflare still blocks the address would come back with the next send or
     * weekly read.
     */
    async clear(
      actor: Actor,
      id: string,
      lift: (email: string) => Promise<void> = async () => {},
    ): Promise<void> {
      if (!can(actor, "people")) throw new ForbiddenError();
      const [row] = await db
        .select()
        .from(schema.undeliverableAddress)
        .where(eq(schema.undeliverableAddress.id, id));
      if (!row) throw new NotFoundError();
      await lift(row.email);
      await db.delete(schema.undeliverableAddress).where(eq(schema.undeliverableAddress.id, id));
    },
  };
}
