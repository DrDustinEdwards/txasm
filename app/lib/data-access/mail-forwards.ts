import { and, asc, eq, isNotNull, ne } from "drizzle-orm";
import { isEmail } from "@dustinedwards/site-runtime/email";
import * as schema from "../../db/schema";
import { SITE_HOST } from "../site-meta";
import {
  type Actor,
  type DB,
  AlreadyExistsError,
  firstOrNotFound,
  ForbiddenError,
  isAdmin,
  ValidationError,
} from "./core";

const ownDomain = () => `@${SITE_HOST}`;

/** The part of an address before the @, as the table keeps it, typed alone or with the site's domain; null when it is not
 * a usable one. */
function localPart(address: string): string | null {
  const typed = address.trim().toLowerCase();
  const local = typed.endsWith(ownDomain()) ? typed.slice(0, -ownDomain().length) : typed;
  return /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/.test(local) ? local : null;
}

const atOwnDomain = (inbox: string) => inbox.toLowerCase().endsWith(ownDomain());

/** Every inbox once, whatever case it was typed in. One at the site's own domain is left out: its mail would come back here. */
function distinct(inboxes: (string | null)[]): string[] {
  const seen = new Map<string, string>();
  for (const inbox of inboxes) {
    const clean = inbox?.trim();
    if (clean && !atOwnDomain(clean) && !seen.has(clean.toLowerCase()))
      seen.set(clean.toLowerCase(), clean);
  }
  return [...seen.values()];
}

// The site's mail forwards: which inboxes an address at the site's domain reaches. An admin keeps the list; the mail
// handler (workers/mail.ts) reads it for each message that arrives.
export function createMailForwards(db: DB) {
  const officerInboxes = async () =>
    (
      await db
        .select({ email: schema.branchOfficer.email })
        .from(schema.branchOfficer)
        .where(
          and(
            eq(schema.branchOfficer.section, "officer"),
            isNotNull(schema.branchOfficer.email),
            ne(schema.branchOfficer.email, ""),
          ),
        )
    ).map((row) => row.email);

  return {
    /** The inboxes a message to `address` goes to; none when the address is not on the list. */
    async inboxesFor(address: string): Promise<string[]> {
      const local = localPart(address.split("@")[0]!);
      if (!local) return [];
      const rows = await db
        .select()
        .from(schema.mailForward)
        .where(eq(schema.mailForward.address, local));
      const inboxes = rows.map((row) => row.destination);
      if (rows.some((row) => row.destination === null)) inboxes.push(...(await officerInboxes()));
      return distinct(inboxes);
    },

    /** The whole list for the admin page, with the officers' inboxes as they stand now. */
    async list(actor: Actor) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const rows = await db
        .select()
        .from(schema.mailForward)
        .orderBy(asc(schema.mailForward.address), asc(schema.mailForward.destination));
      return { rows, officers: distinct(await officerInboxes()) };
    },

    /** Adds one inbox to an address, or with no inbox makes the address reach every current officer. */
    async add(actor: Actor, input: { address: string; destination?: string | null }) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      const address = localPart(input.address);
      if (!address) {
        throw new ValidationError(
          "Enter the part before the @: letters, numbers, dots, hyphens, and underscores.",
        );
      }
      // Kept in lower case, so one inbox is one row however it was typed.
      const destination = input.destination?.trim().toLowerCase() || null;
      if (destination && !isEmail(destination)) {
        throw new ValidationError("Enter a valid email address to forward to.");
      }
      if (destination && atOwnDomain(destination)) {
        throw new ValidationError(`Forward to an inbox outside ${SITE_HOST}.`);
      }
      const same = await db
        .select({ destination: schema.mailForward.destination })
        .from(schema.mailForward)
        .where(eq(schema.mailForward.address, address));
      const key = (inbox: string | null) => inbox?.toLowerCase() ?? null;
      const taken = () =>
        new AlreadyExistsError(
          destination
            ? "This address already forwards to that inbox."
            : "This address already reaches every current officer.",
        );
      if (same.some((row) => key(row.destination) === key(destination))) throw taken();
      const [row] = await db
        .insert(schema.mailForward)
        .values({ address, destination })
        // The database settles two adds at once: the second writes nothing.
        .onConflictDoNothing()
        .returning();
      if (!row) throw taken();
      return row;
    },

    async remove(actor: Actor, id: string) {
      if (!isAdmin(actor)) throw new ForbiddenError();
      await firstOrNotFound(
        db
          .delete(schema.mailForward)
          .where(eq(schema.mailForward.id, id))
          .returning({ id: schema.mailForward.id }),
      );
    },
  };
}
