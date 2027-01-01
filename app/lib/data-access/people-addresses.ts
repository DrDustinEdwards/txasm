import { and, asc, eq, isNull, ne, not, sql } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import { base64url, sha256Hex } from "@dustinedwards/site-runtime/encoding";
import { isEmail } from "@dustinedwards/site-runtime/email";
import * as schema from "../../db/schema";
import { type DB, ValidationError } from "./core";
import { mergedGroup, personIdForEmail, provesIdentity, topPersonId } from "./people-find";
import { normalizeName, splitPersonName } from "./people-names";

// The addresses on a signed-in person's own record (/account). The sign-in address is theirs by signing in; another
// address they add is stored unverified, with a one-time link mailed to it, and counts as theirs once the link is used
// while signed in as the same person. An address that is on another person is refused with the same words as any other
// refusal, so the form never says whose it is. Only the hash of a link's token is kept.

/** How long a confirm link works, said in the mail: 24 hours. */
const ADDRESS_TOKEN_MS = 24 * 60 * 60 * 1000;
export const ADDRESS_TOKEN_WORDS = "24 hours";
/** How many addresses one record holds, so the list stays a list. */
const MAX_ADDRESSES = 10;

export interface Signer {
  id: string;
  email: string;
  name: string | null;
}

export type ConfirmResult = "confirmed" | "invalid" | "expired" | "other-account";

const lower = (email: string) => email.trim().toLowerCase();
const REFUSED = "That address cannot be added. Check it, or try another.";

/** A person's name columns as their record holds a new name. */
export const nameFields = (name: string) => ({ displayName: name, ...splitPersonName(name) });

/** Keeps a spelling on a person, once. */
export const addSpelling = (db: DB, personId: string, name: string) =>
  db
    .insert(schema.personName)
    .values({ personId, name, normalized: normalizeName(name) })
    .onConflictDoNothing();

export function createPersonAddresses(db: DB) {
  /** The signed-in person's id; made from the account's name and sign-in address when they have none yet. */
  async function ensurePerson(user: Signer): Promise<string> {
    const found = await personIdForEmail(db, user.email);
    if (found) return found;
    const address = lower(user.email);
    const displayName = user.name?.trim() || address.split("@")[0];
    const id = crypto.randomUUID();
    // An imported contact row for the sign-in address is proved by this very sign-in (proveSignInAddress); one left
    // here is on a person who is not found by it, so the address cannot also be filed anew.
    const [taken] = await db
      .select({ id: schema.personEmail.id })
      .from(schema.personEmail)
      .where(eq(schema.personEmail.email, address));
    if (taken) throw new ValidationError(REFUSED);
    await db.batch([
      db.insert(schema.person).values({ id, displayName, ...splitPersonName(displayName) }),
      db
        .insert(schema.personName)
        .values({ personId: id, name: displayName, normalized: normalizeName(displayName) }),
      db.insert(schema.personEmail).values({
        personId: id,
        email: address,
        source: "account",
        verified: true,
        preferred: true,
      }),
    ]);
    return id;
  }

  /** One of the signed-in person's own address rows, or a refusal that says only that it is not theirs. */
  async function ownRow(user: Signer, addressId: string) {
    const personId = await personIdForEmail(db, user.email);
    const [row] = await db
      .select()
      .from(schema.personEmail)
      .where(eq(schema.personEmail.id, addressId));
    if (!personId || !row || (await topPersonId(db, row.personId)) !== personId) {
      throw new ValidationError("That address is not on your record.");
    }
    return row;
  }

  /** Every address on the person's record, the ones on records merged into it included. */
  async function mine(personId: string) {
    return db
      .select()
      .from(schema.personEmail)
      .where(inList(schema.personEmail.personId, await mergedGroup(db, personId)))
      .orderBy(asc(schema.personEmail.createdAt));
  }

  return {
    /** The name a signed-in person gives their account is their record's name too, when they have a record. */
    async rename(user: Pick<Signer, "email">, name: string): Promise<void> {
      const personId = await personIdForEmail(db, user.email);
      if (!personId) return;
      const update = db
        .update(schema.person)
        .set(nameFields(name))
        .where(eq(schema.person.id, personId));
      if (normalizeName(name)) await db.batch([update, addSpelling(db, personId, name)]);
      else await update;
    },

    /**
     * Signing in with an address proves it: a contact address imported for this person becomes theirs, so the sign-in
     * finds their record, and an address another record only claimed is dropped. Called when a session starts; changes
     * nothing for any other address.
     */
    async proveSignInAddress(userId: string): Promise<void> {
      const [account] = await db
        .select({ email: schema.user.email })
        .from(schema.user)
        .where(eq(schema.user.id, userId));
      if (!account) return;
      const address = lower(account.email);
      await db.batch([
        db
          .update(schema.personEmail)
          .set({ verified: true, source: "account" })
          .where(
            and(
              eq(schema.personEmail.email, address),
              eq(schema.personEmail.source, "imported"),
              eq(schema.personEmail.verified, false),
            ),
          ),
        // An address somebody typed on a record and never confirmed is only a claim; the account that signs in with it
        // owns it, so the claim goes and this sign-in gets a record of its own.
        db
          .delete(schema.personEmail)
          .where(
            and(
              eq(schema.personEmail.email, address),
              eq(schema.personEmail.source, "account"),
              eq(schema.personEmail.verified, false),
            ),
          ),
      ]);
    },

    /**
     * An account's sign-in address changed, confirmed from both addresses: the new one is filed as proved on the person
     * the old one finds, so the account keeps its record. One proved for another person already stays theirs.
     */
    async moveSignInAddress(from: string, to: string): Promise<void> {
      const [old, email] = [lower(from), lower(to)];
      const personId = await personIdForEmail(db, old);
      if (!personId) return;
      const [was] = await db
        .select({ preferred: schema.personEmail.preferred })
        .from(schema.personEmail)
        .where(eq(schema.personEmail.email, old));
      const mineNow = { personId, source: "account" as const, verified: true };
      const [filed] = await db
        .insert(schema.personEmail)
        .values({ ...mineNow, email })
        .onConflictDoUpdate({
          target: schema.personEmail.email,
          set: mineNow,
          setWhere: not(provesIdentity!),
        })
        .returning({ id: schema.personEmail.id });
      // Mail follows the sign-in address when it went to the old one.
      if (filed && was?.preferred) {
        await db.batch([
          db
            .update(schema.personEmail)
            .set({ preferred: false })
            .where(eq(schema.personEmail.email, old)),
          db
            .update(schema.personEmail)
            .set({ preferred: true })
            .where(eq(schema.personEmail.id, filed.id)),
        ]);
      }
    },

    /** The addresses on the signed-in person's record, the sign-in address marked; null when they have no person yet. */
    async addressesFor(user: Signer) {
      const personId = await personIdForEmail(db, user.email);
      if (!personId) return null;
      const rows = await mine(personId);
      const signIn = lower(user.email);
      // With none marked, the sign-in address is where mail goes.
      const anyPreferred = rows.some((r) => r.preferred);
      return {
        personId,
        addresses: rows.map((r) => ({
          id: r.id,
          email: r.email,
          source: r.source,
          verified: r.verified,
          signIn: r.email === signIn,
          preferred: anyPreferred ? r.preferred : r.email === signIn,
        })),
      };
    },

    /**
     * Stores `raw` unverified on the signed-in person's record and returns the token to mail to it. A person with no
     * record yet gets one first. An address on another person is refused like any bad address.
     */
    async addAddress(user: Signer, raw: string): Promise<{ token: string; email: string }> {
      const email = lower(raw);
      if (!isEmail(email)) throw new ValidationError("Enter a valid email address.");
      const personId = await ensurePerson(user);
      const rows = await mine(personId);
      const [existing] = await db
        .select()
        .from(schema.personEmail)
        .where(eq(schema.personEmail.email, email));
      if (existing && (await topPersonId(db, existing.personId)) !== personId) {
        throw new ValidationError(REFUSED);
      }
      if (existing?.verified && existing.source !== "imported") {
        throw new ValidationError("That address is already on your record.");
      }
      if (!existing && rows.length >= MAX_ADDRESSES) {
        throw new ValidationError(
          `A record holds up to ${MAX_ADDRESSES} addresses. Remove one first.`,
        );
      }
      const row =
        existing ??
        (
          await db
            .insert(schema.personEmail)
            .values({ personId, email, source: "account", verified: false })
            .returning()
        )[0];
      const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
      await db.batch([
        // A newer link replaces the older ones for this address.
        db
          .delete(schema.personEmailToken)
          .where(
            and(
              eq(schema.personEmailToken.personEmailId, row.id),
              isNull(schema.personEmailToken.usedAt),
            ),
          ),
        db.insert(schema.personEmailToken).values({
          personEmailId: row.id,
          tokenHash: await sha256Hex(token),
          expiresAt: new Date(Date.now() + ADDRESS_TOKEN_MS),
        }),
      ]);
      return { token, email };
    },

    /** Uses a link's token: the address becomes verified, only when signed in as the person it is on. */
    async confirmAddress(user: Signer, token: string): Promise<ConfirmResult> {
      const [found] = await db
        .select({
          id: schema.personEmailToken.id,
          expiresAt: schema.personEmailToken.expiresAt,
          usedAt: schema.personEmailToken.usedAt,
          addressId: schema.personEmail.id,
          personId: schema.personEmail.personId,
        })
        .from(schema.personEmailToken)
        .innerJoin(
          schema.personEmail,
          eq(schema.personEmail.id, schema.personEmailToken.personEmailId),
        )
        .where(eq(schema.personEmailToken.tokenHash, await sha256Hex(token)));
      if (!found || found.usedAt) return "invalid";
      if (found.expiresAt.getTime() <= Date.now()) return "expired";
      const signedIn = await personIdForEmail(db, user.email);
      if (!signedIn || signedIn !== (await topPersonId(db, found.personId))) return "other-account";
      await db.batch([
        db
          .update(schema.personEmail)
          .set({ verified: true, source: "account" })
          .where(
            and(
              eq(schema.personEmail.id, found.addressId),
              // The link is used once: a second use in the same moment writes nothing.
              sql`exists (select 1 from person_email_token where id = ${found.id} and used_at is null)`,
            ),
          ),
        db
          .update(schema.personEmailToken)
          .set({ usedAt: new Date() })
          .where(
            and(eq(schema.personEmailToken.id, found.id), isNull(schema.personEmailToken.usedAt)),
          ),
      ]);
      return "confirmed";
    },

    /** Takes an address off the record, any but the one they sign in with. */
    async removeAddress(user: Signer, addressId: string): Promise<void> {
      const row = await ownRow(user, addressId);
      if (row.email === lower(user.email)) {
        throw new ValidationError("The address you sign in with cannot be removed.");
      }
      await db.delete(schema.personEmail).where(eq(schema.personEmail.id, addressId));
      // The preferred address went: the sign-in address is it again.
      if (row.preferred) {
        await db
          .update(schema.personEmail)
          .set({ preferred: true })
          .where(eq(schema.personEmail.email, lower(user.email)));
      }
    },

    /** Marks one verified address preferred and clears the rest: exactly one per person. */
    async setPreferred(user: Signer, addressId: string): Promise<void> {
      const row = await ownRow(user, addressId);
      if (!row.verified) throw new ValidationError("Confirm the address first.");
      const group = await mergedGroup(db, await topPersonId(db, row.personId));
      await db.batch([
        db
          .update(schema.personEmail)
          .set({ preferred: false })
          .where(
            and(inList(schema.personEmail.personId, group), ne(schema.personEmail.id, row.id)),
          ),
        db
          .update(schema.personEmail)
          .set({ preferred: true })
          .where(eq(schema.personEmail.id, row.id)),
      ]);
    },
  };
}
