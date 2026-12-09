import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import {
  DEFAULT_ACTIVE_MONTHS,
  DEFAULT_WORD_LIMIT,
  DEFAULT_PROFILE_ROLES,
  PROFILE_ROLES,
  type ProfileRole,
} from "../vocab";
import { type Actor, type DB, ForbiddenError, isAdmin, ValidationError } from "./core";
import { DEFAULT_DELETED_RECORD_YEARS } from "../retention-periods";
import { isEmail } from "@dustinedwards/site-runtime/email";
import { isHttpUrl } from "@dustinedwards/site-runtime/url";

export const PLATFORM_SETTINGS_ID = "default";

/** The longest code of conduct agreement the settings take. */
const CONDUCT_TEXT_MAX = 500;

export interface FooterLink {
  label: string;
  url: string;
}

export interface PlatformSettings {
  orgName: string;
  shortName: string;
  orgFullName: string;
  foundingYear: number | null;
  contactEmail: string | null;
  facebookUrl: string | null;
  footerLinks: FooterLink[];
  defaultAbstractWordLimit: number;
  profileRoles: ProfileRole[];
  activeMonths: number;
  /** The agreement a registrant ticks; empty asks none. */
  conductText: string;
  /** The code of conduct the agreement names, or null. */
  conductUrl: string | null;
  /** No registration fee is refunded after the meeting's early registration deadline. */
  refundsEndAtEarlyDeadline: boolean;
  /** Years after its meeting that a registration keeps the name and email of someone who deleted their account. */
  deletedRecordYears: number;
}

export interface PlatformSettingsPatch {
  orgName?: string;
  shortName?: string;
  orgFullName?: string;
  foundingYear?: number | null;
  contactEmail?: string | null;
  facebookUrl?: string | null;
  footerLinks?: FooterLink[];
  defaultAbstractWordLimit?: number;
  profileRoles?: string[];
  activeMonths?: number;
  conductText?: string;
  conductUrl?: string | null;
  refundsEndAtEarlyDeadline?: boolean;
  deletedRecordYears?: number;
}

function parseProfileRoles(raw: string | null): ProfileRole[] {
  if (raw === null) return [...DEFAULT_PROFILE_ROLES];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return PROFILE_ROLES.filter((role) => parsed.includes(role));
  } catch {
    // A value that is not JSON reads as the default, like the footer links.
  }
  return [...DEFAULT_PROFILE_ROLES];
}

function parseFooterLinks(raw: string | null): FooterLink[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const links: FooterLink[] = [];
  for (const entry of parsed) {
    if (entry && typeof entry === "object") {
      const label = String((entry as Record<string, unknown>).label ?? "").trim();
      const url = String((entry as Record<string, unknown>).url ?? "").trim();
      if (label && isSafeLink(url)) links.push({ label, url: currentUrl(label, url) });
    }
  }
  return links;
}

// The footer's "Awards" link was stored as /awardees (the recipient search) before the awards index existed at /awards.
// Settings saved then still hold it, so the old value is read as the new one and no database change is needed.
const currentUrl = (label: string, url: string) =>
  label.toLowerCase() === "awards" && url === "/awardees" ? "/awards" : url;

// A footer link is an http(s) address or a path on this site, never a javascript: or data: URL.
const isSafeLink = (url: string) => /^(https?:\/\/|\/(?![\\/]))/i.test(url);

function cleanFooterLinks(links: FooterLink[]): FooterLink[] {
  const cleaned: FooterLink[] = [];
  for (const link of links) {
    const label = (link?.label ?? "").trim();
    const url = (link?.url ?? "").trim();
    if (!label || !url) continue;
    if (!isSafeLink(url))
      throw new ValidationError("A footer link must start with http, https or /.");
    cleaned.push({ label, url });
  }
  return cleaned;
}

export function resolveSettings(
  row: Omit<typeof schema.platformSettings.$inferSelect, "id" | "createdAt" | "updatedAt">,
): PlatformSettings {
  return {
    orgName: row.orgName ?? "",
    shortName: row.shortName ?? "",
    orgFullName: row.orgFullName ?? "",
    foundingYear: row.foundingYear,
    contactEmail: row.contactEmail,
    facebookUrl: row.facebookUrl,
    footerLinks: parseFooterLinks(row.footerLinks),
    defaultAbstractWordLimit: row.defaultAbstractWordLimit,
    profileRoles: parseProfileRoles(row.profileRoles),
    activeMonths: row.activeMonths,
    conductText: row.conductText ?? "",
    conductUrl: row.conductUrl,
    refundsEndAtEarlyDeadline: row.refundsEndAtEarlyDeadline,
    deletedRecordYears: row.deletedRecordYears,
  };
}

export function createSettings(db: DB) {
  return {
    async get(): Promise<PlatformSettings> {
      const existing = await db.query.platformSettings.findFirst({
        where: eq(schema.platformSettings.id, PLATFORM_SETTINGS_ID),
      });
      // Before an admin first saves (or the seed script runs), the blank identity and the named defaults.
      return resolveSettings(
        existing ?? {
          orgName: null,
          shortName: null,
          orgFullName: null,
          tagline: null,
          foundingYear: null,
          contactEmail: null,
          facebookUrl: null,
          footerLinks: null,
          defaultAbstractWordLimit: DEFAULT_WORD_LIMIT,
          profileRoles: null,
          activeMonths: DEFAULT_ACTIVE_MONTHS,
          conductText: schema.FIRST_CONDUCT_TEXT,
          conductUrl: null,
          refundsEndAtEarlyDeadline: true,
          deletedRecordYears: DEFAULT_DELETED_RECORD_YEARS,
        },
      );
    },

    async update(actor: Actor, patch: PlatformSettingsPatch): Promise<PlatformSettings> {
      if (!isAdmin(actor)) throw new ForbiddenError();

      const set: Partial<typeof schema.platformSettings.$inferInsert> = {};
      if (patch.orgName !== undefined) set.orgName = patch.orgName.trim() || null;
      if (patch.shortName !== undefined) {
        set.shortName = patch.shortName.trim() || null;
      }
      if (patch.orgFullName !== undefined) {
        set.orgFullName = patch.orgFullName.trim() || null;
      }
      if (patch.foundingYear !== undefined) {
        if (patch.foundingYear !== null) {
          if (
            !Number.isInteger(patch.foundingYear) ||
            patch.foundingYear < 1800 ||
            patch.foundingYear > 2200
          ) {
            throw new ValidationError("Enter a valid founding year.");
          }
        }
        set.foundingYear = patch.foundingYear;
      }
      if (patch.contactEmail !== undefined) {
        const email = patch.contactEmail?.trim() ?? "";
        if (email && !isEmail(email)) {
          throw new ValidationError("Enter a valid contact email.");
        }
        set.contactEmail = email || null;
      }
      if (patch.facebookUrl !== undefined) {
        const url = patch.facebookUrl?.trim() ?? "";
        if (url && !isHttpUrl(url)) {
          throw new ValidationError("The Facebook URL must start with http.");
        }
        set.facebookUrl = url || null;
      }
      if (patch.footerLinks !== undefined) {
        set.footerLinks = JSON.stringify(cleanFooterLinks(patch.footerLinks));
      }
      if (patch.defaultAbstractWordLimit !== undefined) {
        if (
          !Number.isInteger(patch.defaultAbstractWordLimit) ||
          patch.defaultAbstractWordLimit < 1
        ) {
          throw new ValidationError(
            "The default word limit must be a whole number of one or more.",
          );
        }
        set.defaultAbstractWordLimit = patch.defaultAbstractWordLimit;
      }
      if (patch.profileRoles !== undefined) {
        const unknown = patch.profileRoles.filter(
          (r) => !(PROFILE_ROLES as readonly string[]).includes(r),
        );
        if (unknown.length > 0) throw new ValidationError("Choose profile groups from the list.");
        set.profileRoles = JSON.stringify(
          PROFILE_ROLES.filter((r) => patch.profileRoles!.includes(r)),
        );
      }
      if (patch.activeMonths !== undefined) {
        if (!Number.isInteger(patch.activeMonths) || patch.activeMonths < 1) {
          throw new ValidationError("Active months must be a whole number of one or more.");
        }
        set.activeMonths = patch.activeMonths;
      }
      if (patch.deletedRecordYears !== undefined) {
        if (!Number.isInteger(patch.deletedRecordYears) || patch.deletedRecordYears < 1) {
          throw new ValidationError(
            "Years to keep a record must be a whole number of one or more.",
          );
        }
        set.deletedRecordYears = patch.deletedRecordYears;
      }
      if (patch.conductText !== undefined) {
        const text = patch.conductText.trim();
        if (text.length > CONDUCT_TEXT_MAX) {
          throw new ValidationError(
            `Keep the code of conduct agreement to ${CONDUCT_TEXT_MAX} characters or fewer.`,
          );
        }
        set.conductText = text || null;
      }
      if (patch.conductUrl !== undefined) {
        const url = patch.conductUrl?.trim() ?? "";
        if (url && !isSafeLink(url)) {
          throw new ValidationError("The code of conduct link must start with http, https or /.");
        }
        set.conductUrl = url || null;
      }
      if (patch.refundsEndAtEarlyDeadline !== undefined) {
        set.refundsEndAtEarlyDeadline = patch.refundsEndAtEarlyDeadline;
      }

      if (Object.keys(set).length > 0) {
        await db
          .insert(schema.platformSettings)
          .values({ id: PLATFORM_SETTINGS_ID, ...set })
          .onConflictDoUpdate({ target: schema.platformSettings.id, set });
      }
      return this.get();
    },
  };
}
