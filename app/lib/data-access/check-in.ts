import { and, asc, eq, isNull, or } from "drizzle-orm";
import { inList, isUniqueViolation, likeContains } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { dueCentsOf } from "../registration-money";
import { registeredForMe } from "./registration-attendee";
import {
  type Actor,
  type DB,
  clampSearchTerm,
  ForbiddenError,
  runsRegistrations,
  NotFoundError,
} from "./core";

// No 0, O, 1, I or L: a code read aloud or typed at the desk is not misheard.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LENGTH = 10;

/** A new check-in code: 10 characters from an alphabet without look-alikes, drawn from the Worker's random source. */
export function newCheckInCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

/**
 * The code in what a desk typed or a scanner read: the code itself, or a page address that carries it as ?code=.
 * Spaces and dashes are ignored and letters upcased. Null when nothing in it can be a code.
 */
export function codeFrom(input: string): string | null {
  const raw = input.trim();
  let value = raw;
  try {
    value = new URL(raw).searchParams.get("code") ?? raw;
  } catch {
    // Not an address: the text is the code.
  }
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  return new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`).test(code) ? code : null;
}

type Registration = typeof schema.registration.$inferSelect;

// The desk side of a registration: the code its QR holds, and finding a person to check in. Checking in is the
// registration admin's checkIn (registration-admin.ts); this only finds who.
export function createCheckIn(db: DB) {
  const ensureCode = async (row: Registration): Promise<string> => {
    if (row.checkInCode) return row.checkInCode;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = newCheckInCode();
      try {
        // Only while it has none: two first looks at once leave one code, never two.
        await db
          .update(schema.registration)
          .set({ checkInCode: code })
          .where(and(eq(schema.registration.id, row.id), isNull(schema.registration.checkInCode)));
      } catch (error) {
        if (isUniqueViolation(error)) continue;
        throw error;
      }
      const current = await db.query.registration.findFirst({
        columns: { checkInCode: true },
        where: eq(schema.registration.id, row.id),
      });
      if (current?.checkInCode) return current.checkInCode;
    }
    throw new Error("could not make a check-in code");
  };

  const view = (row: Registration, items: { label: string; quantity: number }[]) => ({
    id: row.id,
    editionId: row.editionId,
    name: `${row.firstName} ${row.lastName}`.trim(),
    badgeName: row.badgeName,
    email: row.email,
    institution: row.institution,
    categoryLabel: row.categoryLabel,
    items,
    status: row.status,
    paymentStatus: row.paymentStatus,
    // What the person still owes at the desk: all of it while unpaid, the balance of a changed registration after.
    balanceCents: dueCentsOf(row),
    checkedInAt: row.checkedInAt,
  });

  const itemsOf = async (rows: Registration[]) => {
    const items = rows.length
      ? await db
          .select()
          .from(schema.registrationItem)
          .where(
            inList(
              schema.registrationItem.registrationId,
              rows.map((row) => row.id),
            ),
          )
      : [];
    return (row: Registration) =>
      items
        .filter((item) => item.registrationId === row.id)
        .map((item) => ({ label: item.label, quantity: item.quantity }));
  };

  // Each registration with its meeting's name and its check-in code (made now if it has none).
  const withCodes = async <Row extends Registration>(rows: Row[]) => {
    const editions = rows.length
      ? await db
          .select({ id: schema.edition.id, name: schema.edition.name, slug: schema.edition.slug })
          .from(schema.edition)
          .where(inList(schema.edition.id, [...new Set(rows.map((row) => row.editionId))]))
      : [];
    return Promise.all(
      rows.map(async (row) => ({
        ...row,
        checkInCode: await ensureCode(row),
        edition: editions.find((e) => e.id === row.editionId) ?? null,
      })),
    );
  };

  return {
    /** Every active registration the account made, each with its check-in code (made now if it has none). */
    async mine(actor: Actor, editionId?: string) {
      const rows = await db
        .select()
        .from(schema.registration)
        .where(
          and(
            eq(schema.registration.registeredById, actor.userId),
            eq(schema.registration.status, "active"),
            editionId ? eq(schema.registration.editionId, editionId) : undefined,
          ),
        )
        .orderBy(asc(schema.registration.createdAt));
      return withCodes(rows);
    },

    /** The registrations other accounts made for this account's own addresses, each with its check-in code. */
    async forMe(actor: Actor, editionId?: string) {
      return withCodes(await registeredForMe(db, actor, editionId));
    },

    /** The meetings the account has an active registration for. Reads only: no check-in code is made. */
    async editionIds(actor: Actor): Promise<string[]> {
      const rows = await db
        .selectDistinct({ editionId: schema.registration.editionId })
        .from(schema.registration)
        .where(
          and(
            eq(schema.registration.registeredById, actor.userId),
            eq(schema.registration.status, "active"),
          ),
        );
      return rows.map((row) => row.editionId);
    },

    /** How many of the meeting's active registrations have checked in. */
    async counts(actor: Actor, editionId: string) {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      const rows = await db
        .select({ checkedInAt: schema.registration.checkedInAt })
        .from(schema.registration)
        .where(
          and(
            eq(schema.registration.editionId, editionId),
            eq(schema.registration.status, "active"),
          ),
        );
      return { active: rows.length, here: rows.filter((r) => r.checkedInAt).length };
    },

    /** The registration behind a scanned or typed code, for this meeting's desk. */
    async byCode(actor: Actor, editionId: string, input: string) {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      const code = codeFrom(input);
      if (!code) throw new NotFoundError();
      const row = await db.query.registration.findFirst({
        where: and(
          eq(schema.registration.editionId, editionId),
          eq(schema.registration.checkInCode, code),
        ),
      });
      if (!row) throw new NotFoundError();
      return view(row, (await itemsOf([row]))(row));
    },

    /** The meeting's active registrations as name badges, in surname order, for the chair to print. */
    async badges(actor: Actor, editionId: string) {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      const rows = await db
        .select()
        .from(schema.registration)
        .where(
          and(
            eq(schema.registration.editionId, editionId),
            eq(schema.registration.status, "active"),
          ),
        )
        .orderBy(asc(schema.registration.lastName), asc(schema.registration.firstName));
      return rows.map((row) => ({
        name: row.badgeName?.trim() || `${row.firstName} ${row.lastName}`.trim(),
        institution: row.institution,
        category: row.categoryLabel,
      }));
    },

    /** People whose name, address or institution holds the typed text, active registrations first. */
    async search(actor: Actor, editionId: string, query: string) {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      const term = clampSearchTerm(query);
      if (term.length < 2) return [];
      const rows = await db
        .select()
        .from(schema.registration)
        .where(
          and(
            eq(schema.registration.editionId, editionId),
            or(
              likeContains(schema.registration.lastName, term),
              likeContains(schema.registration.firstName, term),
              likeContains(schema.registration.email, term),
              likeContains(schema.registration.badgeName, term),
            ),
          ),
        )
        .orderBy(asc(schema.registration.status), asc(schema.registration.lastName))
        .limit(12);
      const itemsFor = await itemsOf(rows);
      return rows.map((row) => view(row, itemsFor(row)));
    },
  };
}
