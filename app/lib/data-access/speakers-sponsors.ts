import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { isEmptyRichText } from "capsomer/behavior/rich-text-field";
import { sanitizeBody } from "../richtext";
import { type Invitation, SPEAKER_ROLES, type SpeakerRole } from "../vocab";
import {
  type Actor,
  type DB,
  ForbiddenError,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";
import { runBatch } from "@dustinedwards/site-runtime/d1";
import { invitationAfter } from "./program-model";
import { isHttpUrl } from "@dustinedwards/site-runtime/url";
import { entryPerson } from "./service";

export interface InvitedSpeakerInput {
  editionId: string;
  name: string;
  affiliation?: string | null;
  role?: SpeakerRole | null;
  invitation?: Invitation | null;
  talkTitle?: string | null;
  bio?: string; // sanitized to em/sup/sub on write
  sortOrder?: number;
  /** Links the speaker to the person on file with this address; the address is not kept. */
  email?: string | null;
}

export interface InvitedSpeakerPatch {
  name?: string;
  affiliation?: string | null;
  role?: SpeakerRole | null;
  invitation?: Invitation | null;
  talkTitle?: string | null;
  bio?: string;
  sortOrder?: number;
  email?: string | null;
}

export interface SponsorInput {
  editionId: string;
  name: string;
  tier?: string | null;
  url?: string | null;
  sortOrder?: number;
}

export interface SponsorPatch {
  name?: string;
  tier?: string | null;
  url?: string | null;
  sortOrder?: number;
}

export interface SponsorPublic {
  id: string;
  name: string;
  tier: string | null;
  url: string | null;
}

export interface SpeakerPublic {
  id: string;
  name: string;
  affiliation: string | null;
  role: SpeakerRole | null;
  talkTitle: string | null;
  bio: string | null;
}

export function createInvitedSpeakers(db: DB) {
  return {
    async listForEdition(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      return db
        .select()
        .from(schema.invitedSpeaker)
        .where(eq(schema.invitedSpeaker.editionId, editionId))
        .orderBy(schema.invitedSpeaker.sortOrder, schema.invitedSpeaker.name);
    },

    async create(actor: Actor, input: InvitedSpeakerInput) {
      if (!isChair(actor, input.editionId)) throw new ForbiddenError();
      const name = input.name.trim();
      if (!name) throw new ValidationError("Speaker name is required.");
      if (input.role != null && !SPEAKER_ROLES.includes(input.role)) {
        throw new ValidationError("Choose a valid speaker role.");
      }
      const bio = input.bio ? sanitizeBody(input.bio) : null;
      const [created] = await db
        .insert(schema.invitedSpeaker)
        .values({
          editionId: input.editionId,
          name,
          personId: await entryPerson(db, input.email, name),
          affiliation: input.affiliation?.trim() || null,
          role: input.role ?? null,
          invitation: input.invitation ?? null,
          talkTitle: input.talkTitle?.trim() || null,
          bio: bio && !isEmptyRichText(bio) ? bio : null,
          sortOrder: input.sortOrder ?? 0,
        })
        .returning();
      return created;
    },

    async update(actor: Actor, id: string, patch: InvitedSpeakerPatch) {
      const row = await db.query.invitedSpeaker.findFirst({
        where: eq(schema.invitedSpeaker.id, id),
      });
      if (!row) throw new NotFoundError();
      if (!isChair(actor, row.editionId)) throw new ForbiddenError();

      const set: Partial<typeof schema.invitedSpeaker.$inferInsert> = {};
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (!name) throw new ValidationError("Speaker name is required.");
        set.name = name;
      }
      if (patch.name !== undefined || patch.email) {
        set.personId = await entryPerson(db, patch.email, set.name ?? row.name, row);
      }
      if (patch.affiliation !== undefined) {
        set.affiliation = patch.affiliation?.trim() || null;
      }
      if (patch.role !== undefined) {
        if (patch.role != null && !SPEAKER_ROLES.includes(patch.role)) {
          throw new ValidationError("Choose a valid speaker role.");
        }
        set.role = patch.role ?? null;
      }
      if (patch.name !== undefined || patch.invitation !== undefined) {
        const { invitation = row.invitation } = patch;
        set.invitation = invitationAfter(row, { name: set.name ?? row.name, invitation });
      }
      if (patch.talkTitle !== undefined) {
        set.talkTitle = patch.talkTitle?.trim() || null;
      }
      if (patch.bio !== undefined) {
        const bio = patch.bio ? sanitizeBody(patch.bio) : null;
        set.bio = bio && !isEmptyRichText(bio) ? bio : null;
      }
      if (patch.sortOrder !== undefined) set.sortOrder = patch.sortOrder;

      if (Object.keys(set).length > 0) {
        await db.update(schema.invitedSpeaker).set(set).where(eq(schema.invitedSpeaker.id, id));
      }
      return db.query.invitedSpeaker.findFirst({
        where: eq(schema.invitedSpeaker.id, id),
      });
    },

    async remove(actor: Actor, id: string) {
      const row = await db.query.invitedSpeaker.findFirst({
        where: eq(schema.invitedSpeaker.id, id),
      });
      if (!row) throw new NotFoundError();
      if (!isChair(actor, row.editionId)) throw new ForbiddenError();
      // schema.ts says program_item.speaker_id is ON DELETE SET NULL, but the live column was added by ALTER TABLE
      // (migration 0008) with no action, which SQLite cannot change without rebuilding the table. So the items are
      // released here, in the same batch: each keeps its slot and falls back to its kind label.
      await runBatch(db, [
        db
          .update(schema.programItem)
          .set({ speakerId: null })
          .where(eq(schema.programItem.speakerId, id)),
        db.delete(schema.invitedSpeaker).where(eq(schema.invitedSpeaker.id, id)),
      ]);
      return { id };
    },
  };
}

// A sponsor link is rendered as an href on the public program, where escaping
// does not stop a javascript: URL, so only http and https are stored (the same rule settings
// applies to the Facebook URL).
function sponsorUrl(raw: string | null | undefined): string | null {
  const url = raw?.trim() ?? "";
  if (!url) return null;
  if (!isHttpUrl(url)) {
    throw new ValidationError("The sponsor link must start with http:// or https://.");
  }
  return url;
}

export function createSponsors(db: DB) {
  return {
    async listForEdition(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      return db
        .select()
        .from(schema.sponsor)
        .where(eq(schema.sponsor.editionId, editionId))
        .orderBy(schema.sponsor.sortOrder, schema.sponsor.name);
    },

    async create(actor: Actor, input: SponsorInput) {
      if (!isChair(actor, input.editionId)) throw new ForbiddenError();
      const name = input.name.trim();
      if (!name) throw new ValidationError("Sponsor name is required.");
      const [created] = await db
        .insert(schema.sponsor)
        .values({
          editionId: input.editionId,
          name,
          tier: input.tier?.trim() || null,
          url: sponsorUrl(input.url),
          sortOrder: input.sortOrder ?? 0,
        })
        .returning();
      return created;
    },

    async update(actor: Actor, id: string, patch: SponsorPatch) {
      const row = await db.query.sponsor.findFirst({
        where: eq(schema.sponsor.id, id),
      });
      if (!row) throw new NotFoundError();
      if (!isChair(actor, row.editionId)) throw new ForbiddenError();

      const set: Partial<typeof schema.sponsor.$inferInsert> = {};
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (!name) throw new ValidationError("Sponsor name is required.");
        set.name = name;
      }
      if (patch.tier !== undefined) set.tier = patch.tier?.trim() || null;
      if (patch.url !== undefined) set.url = sponsorUrl(patch.url);
      if (patch.sortOrder !== undefined) set.sortOrder = patch.sortOrder;

      if (Object.keys(set).length > 0) {
        await db.update(schema.sponsor).set(set).where(eq(schema.sponsor.id, id));
      }
      return db.query.sponsor.findFirst({ where: eq(schema.sponsor.id, id) });
    },

    async remove(actor: Actor, id: string) {
      const row = await db.query.sponsor.findFirst({
        where: eq(schema.sponsor.id, id),
      });
      if (!row) throw new NotFoundError();
      if (!isChair(actor, row.editionId)) throw new ForbiddenError();
      await db.delete(schema.sponsor).where(eq(schema.sponsor.id, id));
      return { id };
    },
  };
}
