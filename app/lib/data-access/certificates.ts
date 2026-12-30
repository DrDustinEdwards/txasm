import { normalizeName } from "./people-names";
import { and, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { dateRange } from "../meeting-display";
import { placeholdersIn } from "../print-page";
import { escapeHtml } from "@dustinedwards/site-runtime/html";
import { newestMeetingFirst } from "../vocab";
import {
  type Actor,
  type DB,
  ForbiddenError,
  isChair,
  NotFoundError,
  ValidationError,
} from "./core";
import { identityOf } from "./own-abstract";
import { loadPresenters } from "./presenters";
import { type AwardFace, awardRecipientsOf, meetingPresident } from "./certificate-awards";

export const CERTIFICATE_KINDS = ["presentation", "award", "attendance"] as const;
export type CertificateKind = (typeof CERTIFICATE_KINDS)[number];

/** What each certificate is called on the pages that list one. */
export const CERTIFICATE_KIND_NAMES: Record<CertificateKind, string> = {
  presentation: "Certificate of presentation",
  award: "Award certificate",
  attendance: "Certificate of attendance",
};

/** What a meeting's certificates say and who signs them; every field may be empty. */
export interface CertificateSettings {
  presentationHeading: string;
  presentationText: string;
  awardHeading: string;
  awardText: string;
  attendanceHeading: string;
  attendanceText: string;
  signer1Name: string;
  signer1Title: string;
  signer2Name: string;
  signer2Title: string;
  /** When presenters and winners were let download their own; null while only the chair can. */
  releasedAt: Date | null;
}

export type CertificateInput = Omit<CertificateSettings, "releasedAt"> & { released: boolean };

/** The longest each field may be. The award wording and the titles must still be readable once shrunk to fit. */
export const CERTIFICATE_LIMITS = {
  presentationHeading: 120,
  presentationText: 800,
  awardHeading: 120,
  awardText: 400,
  attendanceHeading: 120,
  attendanceText: 800,
  signer1Name: 100,
  signer1Title: 80,
  signer2Name: 100,
  signer2Title: 80,
} as const;

/** The most lines the award wording may be typed on; more would print too small to read. */
const AWARD_TEXT_LINES = 6;

/** The words a certificate's text may carry in braces, replaced with the recipient's own. */
export const CERTIFICATE_FIELDS: Record<CertificateKind, readonly string[]> = {
  presentation: ["name", "title", "meeting", "dates"],
  award: ["name", "award", "placement", "category", "presentation", "student", "meeting", "dates"],
  attendance: ["name", "meeting", "dates"],
};

/** The wording and signers, the fields one meeting's certificates copy from another's. */
const WORDING_FIELDS = Object.keys(CERTIFICATE_LIMITS) as Array<keyof typeof CERTIFICATE_LIMITS>;

/**
 * A certificate of presentation or attendance is not offered until its heading and text are set; an award certificate
 * has the branch's own wording (certificate-wording.ts), so it always is.
 */
export const certificateReady = (settings: CertificateSettings, kind: CertificateKind) =>
  kind === "award" || Boolean(settings[`${kind}Heading`].trim() && settings[`${kind}Text`].trim());

/** Signers are optional: those left blank are left off the page. */
export const signersSet = (settings: CertificateSettings) =>
  Boolean(settings.signer1Name.trim() || settings.signer2Name.trim());

export interface Recipient {
  key: string;
  kind: CertificateKind;
  /** The person's name as it prints. */
  name: string;
  /** What this certificate is for, as HTML: the abstract's title (its own rich text), or plain words escaped. */
  detail: string;
  values: Record<string, string>;
  /** An award certificate's own parts. */
  award?: AwardFace;
}

// Who a certificate is for, kept for the check that it is the signed-in person's.
type Owned = Recipient & {
  userId: string | null;
  email: string | null;
  personId: string | null;
  abstractId: string | null;
};

const strip = ({ key, kind, name, detail, values, award }: Owned): Recipient => ({
  key,
  kind,
  name,
  detail,
  values,
  award,
});

const blank: CertificateSettings = {
  presentationHeading: "",
  presentationText: "",
  awardHeading: "",
  awardText: "",
  attendanceHeading: "",
  attendanceText: "",
  signer1Name: "",
  signer1Title: "",
  signer2Name: "",
  signer2Title: "",
  releasedAt: null,
};

// Certificates of presentation (one per presenter of an accepted abstract) and of an award (one per recipient the meeting
// names). The chair writes the wording and the signers per meeting; the chair downloads any of them, and a person
// downloads their own once the chair has released them.
export function createCertificates(db: DB) {
  const readSettings = async (editionId: string): Promise<CertificateSettings> => {
    const row = await db.query.editionCertificate.findFirst({
      where: eq(schema.editionCertificate.editionId, editionId),
    });
    if (!row) return blank;
    return {
      presentationHeading: row.presentationHeading ?? "",
      presentationText: row.presentationText ?? "",
      awardHeading: row.awardHeading ?? "",
      awardText: row.awardText ?? "",
      attendanceHeading: row.attendanceHeading ?? "",
      attendanceText: row.attendanceText ?? "",
      signer1Name: row.signer1Name ?? "",
      signer1Title: row.signer1Title ?? "",
      signer2Name: row.signer2Name ?? "",
      signer2Title: row.signer2Title ?? "",
      releasedAt: row.releasedAt,
    };
  };

  const editionOf = async (editionId: string) => {
    const ed = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
    if (!ed) throw new NotFoundError();
    return ed;
  };

  const ownedOf = async (
    edition: typeof schema.edition.$inferSelect,
    kind: CertificateKind,
  ): Promise<Owned[]> => {
    const meeting = edition.name;
    const dates = dateRange(edition.meetingStartsAt, edition.meetingEndsAt);
    if (kind === "presentation") {
      return (await loadPresenters(db, edition.id)).flatMap((abs) =>
        abs.presenters.map((p) => ({
          key: p.key,
          kind,
          name: p.name,
          detail: abs.title,
          values: { name: p.name, title: abs.title, meeting, dates },
          userId: p.userId,
          email: p.email,
          personId: p.personId,
          abstractId: abs.abstractId,
        })),
      );
    }
    if (kind === "attendance") {
      // A certificate of attendance is for a registrant the desk checked in at the meeting, once it has started, whose
      // registration is not left unpaid.
      if (!edition.meetingStartsAt || edition.meetingStartsAt.getTime() > Date.now()) return [];
      const rows = await db
        .select({
          id: schema.registration.id,
          firstName: schema.registration.firstName,
          lastName: schema.registration.lastName,
          institution: schema.registration.institution,
          registeredById: schema.registration.registeredById,
          held: schema.registration.heldByAttendee,
          email: schema.registration.email,
          personId: schema.registration.personId,
        })
        .from(schema.registration)
        .where(
          and(
            eq(schema.registration.editionId, edition.id),
            eq(schema.registration.status, "active"),
            ne(schema.registration.paymentStatus, "unpaid"),
            isNotNull(schema.registration.checkedInAt),
          ),
        )
        .orderBy(schema.registration.lastName, schema.registration.firstName);
      return rows.map((r) => {
        const name = `${r.firstName} ${r.lastName}`.trim();
        return {
          key: r.id,
          kind,
          name,
          detail: escapeHtml(r.institution ?? ""),
          values: { name, meeting, dates },
          // Whoever controls it: the account that made it, unless it was handed to the person it is for, whose own
          // address then claims it.
          userId: r.held ? null : r.registeredById,
          email: r.email,
          personId: r.personId,
          abstractId: null,
        };
      });
    }
    return (await awardRecipientsOf(db, edition.id)).map(({ row: r, face, words }) => ({
      key: r.id,
      kind,
      name: r.personName,
      detail: escapeHtml([r.award, r.placement].filter(Boolean).join(", ")),
      values: {
        name: r.personName,
        award: r.award,
        placement: r.placement ?? "",
        category: face.categoryLine ?? r.category ?? "",
        ...words,
        meeting,
        dates,
      },
      award: face,
      userId: null,
      email: null,
      personId: r.personId,
      abstractId: r.abstractId,
    }));
  };

  /** Whether a certificate is the signed-in person's: their account or address, or a person record they are. */
  const theirs = async (actor: Actor, edition: typeof schema.edition.$inferSelect) => {
    const who = await identityOf(db, actor);
    const mine = (await ownedOf(edition, "presentation")).filter(
      (r) =>
        r.userId === actor.userId ||
        (r.email && who.emails.has(r.email.toLowerCase())) ||
        (r.personId && who.personIds.has(r.personId)),
    );
    const presenting = new Set(mine.map((r) => r.abstractId));
    // The names this person presents under, per abstract: an award not yet linked to a person is theirs by its name.
    const presentedAs = new Set(mine.map((r) => `${r.abstractId}|${normalizeName(r.name)}`));
    return (r: Owned) =>
      r.kind === "attendance"
        ? // The registrant, or the account that registered them.
          r.userId === actor.userId || (r.email !== null && who.emails.has(r.email.toLowerCase()))
        : r.kind === "presentation"
          ? r.abstractId !== null && presenting.has(r.abstractId) && ownsKey(r)
          : // An award is the winner's: their person record, or, for a winner not yet linked to one, their own name on the
            // winning abstract. A co-presenter of the same abstract is not the winner.
            (r.personId !== null && who.personIds.has(r.personId)) ||
            (r.personId === null && presentedAs.has(`${r.abstractId}|${normalizeName(r.name)}`));
    // A presentation certificate is the presenter's own: the one whose line names them, not a co-presenter's.
    function ownsKey(r: Owned) {
      return (
        r.userId === actor.userId ||
        (r.email !== null && who.emails.has(r.email.toLowerCase())) ||
        (r.personId !== null && who.personIds.has(r.personId))
      );
    }
  };

  return {
    async settings(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      return readSettings(editionId);
    },

    async save(actor: Actor, editionId: string, input: CertificateInput) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      await editionOf(editionId);
      const set: Record<string, string | Date | null> = {};
      for (const [field, max] of Object.entries(CERTIFICATE_LIMITS)) {
        const value = String(input[field as keyof typeof CERTIFICATE_LIMITS] ?? "").trim();
        if (value.length > max) {
          throw new ValidationError(
            `Keep the ${field.replace(/[A-Z\d]/g, " $&").toLowerCase()} to ${max} characters or fewer.`,
          );
        }
        set[field] = value || null;
      }
      if (input.awardText.trim().split("\n").length > AWARD_TEXT_LINES) {
        throw new ValidationError(`Keep the award text to ${AWARD_TEXT_LINES} lines or fewer.`);
      }
      // A word in braces that is not one of the kind's fields would print as typed on every certificate.
      for (const kind of CERTIFICATE_KINDS) {
        const allowed = CERTIFICATE_FIELDS[kind];
        for (const field of [`${kind}Heading`, `${kind}Text`] as const) {
          const unknown = placeholdersIn(String(set[field] ?? "")).filter(
            (word) => !allowed.includes(word),
          );
          if (unknown.length > 0) {
            throw new ValidationError(
              `{${unknown[0]}} is not a word the certificate can fill in. Use ${allowed.map((w) => `{${w}}`).join(", ")}.`,
            );
          }
        }
      }
      const before = await readSettings(editionId);
      set.releasedAt = input.released ? (before.releasedAt ?? new Date()) : null;
      await db
        .insert(schema.editionCertificate)
        .values({ editionId, ...set })
        .onConflictDoUpdate({ target: schema.editionCertificate.editionId, set });
    },

    /** Every certificate the meeting can print, for the chair. */
    async list(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const [edition, settings] = await Promise.all([
        editionOf(editionId),
        readSettings(editionId),
      ]);
      // The three kinds (and the president) read side by side rather than one trip after another.
      const [presentations, awards, attendance, president] = await Promise.all([
        ownedOf(edition, "presentation"),
        ownedOf(edition, "award"),
        ownedOf(edition, "attendance"),
        meetingPresident(db, edition),
      ]);
      return {
        settings,
        president,
        presentations: presentations.map(strip),
        awards: awards.map(strip),
        attendance: attendance.map(strip),
      };
    },

    /**
     * The other meetings a chair may copy wording and signers from: ones they chair whose certificates have any set.
     * None while this meeting has its own (copyFrom would refuse), as the Fees page offers a copy only to a meeting with none.
     */
    async copySources(actor: Actor, editionId: string) {
      if (!isChair(actor, editionId)) throw new ForbiddenError();
      const here = await readSettings(editionId);
      if (WORDING_FIELDS.some((f) => here[f].trim())) return [];
      const rows = await db
        .select({
          id: schema.edition.id,
          name: schema.edition.name,
          year: schema.edition.year,
          season: schema.edition.season,
          settings: schema.editionCertificate,
        })
        .from(schema.editionCertificate)
        .innerJoin(schema.edition, eq(schema.edition.id, schema.editionCertificate.editionId))
        .where(ne(schema.edition.id, editionId));
      return rows
        .sort(newestMeetingFirst)
        .filter((row) => isChair(actor, row.id) && WORDING_FIELDS.some((f) => row.settings[f]))
        .map(({ id, name }) => ({ id, name }));
    },

    /**
     * Copies another meeting's headings, wording and signers into this one, so a new meeting starts from the last one's.
     * The chair must chair both. Only into a meeting with none set yet, so nothing typed here is overwritten; the release
     * is not copied: each meeting's chair lets people download their own.
     */
    async copyFrom(actor: Actor, editionId: string, fromEditionId: string) {
      if (!isChair(actor, editionId) || !isChair(actor, fromEditionId)) {
        throw new ForbiddenError();
      }
      if (fromEditionId === editionId) {
        throw new ValidationError("Choose another meeting to copy the wording from.");
      }
      await editionOf(editionId);
      const here = await readSettings(editionId);
      if (WORDING_FIELDS.some((f) => here[f].trim())) {
        throw new ValidationError(
          "This meeting already has certificate wording or signers. Change them here instead.",
        );
      }
      const from = await db.query.editionCertificate.findFirst({
        where: eq(schema.editionCertificate.editionId, fromEditionId),
      });
      if (!from || !WORDING_FIELDS.some((f) => from[f])) {
        throw new ValidationError("That meeting has no certificate wording to copy.");
      }
      const set = Object.fromEntries(WORDING_FIELDS.map((f) => [f, from[f]]));
      await db
        .insert(schema.editionCertificate)
        .values({ editionId, ...set })
        // Only over wording that is still empty: what another chair typed since the check above stays.
        .onConflictDoUpdate({
          target: schema.editionCertificate.editionId,
          set,
          setWhere: and(
            ...WORDING_FIELDS.map(
              (f) => sql`trim(coalesce(${schema.editionCertificate[f]}, '')) = ''`,
            ),
          ),
        });
    },

    /**
     * The certificates to print: all of a kind, or the one with this key. The chair gets any; a person gets only their
     * own, and only after the chair released them.
     */
    async forPrint(actor: Actor, editionId: string, kind: CertificateKind, key?: string) {
      const edition = await editionOf(editionId);
      const settings = await readSettings(editionId);
      let chosen = await ownedOf(edition, kind);
      if (key) chosen = chosen.filter((r) => r.key === key);
      if (!isChair(actor, editionId)) {
        if (!key || !settings.releasedAt) throw new ForbiddenError();
        const mine = await theirs(actor, edition);
        chosen = chosen.filter(mine);
      }
      if (chosen.length === 0) throw new NotFoundError();
      if (!certificateReady(settings, kind)) {
        throw new ValidationError("The wording for this certificate is not set yet.");
      }
      return {
        settings,
        meeting: edition.name,
        president: kind === "award" ? await meetingPresident(db, edition) : null,
        recipients: chosen.map(strip),
      };
    },

    /** The certificates a person may download now: their own, at meetings whose chair released them. */
    async mine(actor: Actor) {
      const released = await db
        .select({ editionId: schema.editionCertificate.editionId })
        .from(schema.editionCertificate)
        .where(isNotNull(schema.editionCertificate.releasedAt));
      if (released.length === 0) return [];
      const editions = await db
        .select()
        .from(schema.edition)
        .where(
          inArray(
            schema.edition.id,
            released.map((r) => r.editionId),
          ),
        );
      const found: Array<{
        editionId: string;
        editionName: string;
        kind: CertificateKind;
        key: string;
        detail: string;
      }> = [];
      for (const edition of editions) {
        const settings = await readSettings(edition.id);
        const mine = await theirs(actor, edition);
        for (const kind of CERTIFICATE_KINDS) {
          if (!certificateReady(settings, kind)) continue;
          for (const r of (await ownedOf(edition, kind)).filter(mine)) {
            found.push({
              editionId: edition.id,
              editionName: edition.name,
              kind,
              key: r.key,
              detail: r.detail,
            });
          }
        }
      }
      return found;
    },
  };
}
