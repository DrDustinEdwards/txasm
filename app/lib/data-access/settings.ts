import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import {
  DEFAULT_ACTIVE_MONTHS,
  DEFAULT_PARENT_ORG_NAME,
  DEFAULT_PARENT_ORG_URL,
  DEFAULT_STATE_CODE,
  DEFAULT_STATE_NAME,
  DEFAULT_TIME_ZONE,
  DEFAULT_WORD_LIMIT,
  WORD_LIMIT_MAX,
} from "../vocab";
import { setOrganization } from "../brand";
import { setMeetingZone } from "../format";
import { type Actor, type DB, FieldErrors, ForbiddenError, isAdmin, ValidationError } from "./core";
import type { FieldError } from "../field-errors";
import type { FooterLink } from "../footer-links";
import { DEFAULT_DELETED_RECORD_YEARS } from "../retention-periods";
import { isEmail } from "@dustinedwards/site-runtime/email";
import { isHttpUrl } from "@dustinedwards/site-runtime/url";

export const PLATFORM_SETTINGS_ID = "default";

export interface PlatformSettings {
  orgName: string;
  shortName: string;
  orgFullName: string;
  /** The line under the footer's wordmark; empty uses the parent society's name. */
  tagline: string;
  foundingYear: number | null;
  contactEmail: string | null;
  facebookUrl: string | null;
  footerLinks: FooterLink[];
  defaultAbstractWordLimit: number;
  activeMonths: number;
  /** No registration fee is refunded after the meeting's early registration deadline. */
  refundsEndAtEarlyDeadline: boolean;
  /** Years after its meeting that a registration keeps the name and email of someone who deleted their account. */
  deletedRecordYears: number;
  /** Whether the public Meetings page draws its chart of accepted abstracts per meeting. */
  showArchiveCharts: boolean;
  /** The one IANA zone of every meeting's times. */
  timeZone: string;
  /** The society the branch belongs to. */
  parentOrgName: string;
  parentOrgUrl: string;
  /** The branch's state, and its two letters as a city is written ("Houston, TX"). */
  stateName: string;
  stateCode: string;
}

export interface PlatformSettingsPatch {
  orgName?: string;
  shortName?: string;
  orgFullName?: string;
  tagline?: string;
  foundingYear?: number | null;
  contactEmail?: string | null;
  facebookUrl?: string | null;
  footerLinks?: FooterLink[];
  defaultAbstractWordLimit?: number;
  activeMonths?: number;
  refundsEndAtEarlyDeadline?: boolean;
  deletedRecordYears?: number;
  showArchiveCharts?: boolean;
  /** Each of these five: empty goes back to its default. */
  timeZone?: string;
  parentOrgName?: string;
  parentOrgUrl?: string;
  stateName?: string;
  stateCode?: string;
  /** When the settings the form showed were last saved (ms), 0 for never; a newer save is refused. */
  basedOn?: number;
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

// A footer link is a whole http(s) address or a path on this site, never a javascript: or data: URL.
const isSafeLink = (url: string) => /^\/(?![\\/])/.test(url) || isHttpUrl(url);

const cleanFooterLinks = (links: FooterLink[]): FooterLink[] =>
  links
    .map((link) => ({ label: link.label.trim(), url: link.url.trim() }))
    .filter((link) => link.label && link.url);

/** The zone as Intl spells it ("America/Chicago"), or null: a place name only, never "CST" or an offset. */
function ianaZone(value: string): string | null {
  if (!value.includes("/") && value !== "UTC") return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export function resolveSettings(
  row: Omit<typeof schema.platformSettings.$inferSelect, "id" | "createdAt" | "updatedAt">,
): PlatformSettings {
  return {
    orgName: row.orgName ?? "",
    shortName: row.shortName ?? "",
    orgFullName: row.orgFullName ?? "",
    tagline: row.tagline ?? "",
    foundingYear: row.foundingYear,
    contactEmail: row.contactEmail,
    facebookUrl: row.facebookUrl,
    footerLinks: parseFooterLinks(row.footerLinks),
    defaultAbstractWordLimit: row.defaultAbstractWordLimit,
    activeMonths: row.activeMonths,
    refundsEndAtEarlyDeadline: row.refundsEndAtEarlyDeadline,
    deletedRecordYears: row.deletedRecordYears,
    showArchiveCharts: row.showArchiveCharts,
    timeZone: row.timeZone,
    parentOrgName: row.parentOrgName,
    parentOrgUrl: row.parentOrgUrl,
    stateName: row.stateName,
    stateCode: row.stateCode,
  };
}

export function createSettings(db: DB) {
  return {
    async get(): Promise<PlatformSettings> {
      const existing = await db.query.platformSettings.findFirst({
        where: eq(schema.platformSettings.id, PLATFORM_SETTINGS_ID),
      });
      // Before an admin first saves (or the seed script runs), the blank identity and the named defaults.
      const settings = resolveSettings(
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
          conductText: null,
          conductUrl: null,
          refundsEndAtEarlyDeadline: true,
          deletedRecordYears: DEFAULT_DELETED_RECORD_YEARS,
          showArchiveCharts: true,
          timeZone: DEFAULT_TIME_ZONE,
          parentOrgName: DEFAULT_PARENT_ORG_NAME,
          parentOrgUrl: DEFAULT_PARENT_ORG_URL,
          stateName: DEFAULT_STATE_NAME,
          stateCode: DEFAULT_STATE_CODE,
        },
      );
      // One site-wide value, the same for every request, so every read puts it where the formatters look.
      setMeetingZone(settings.timeZone);
      setOrganization(settings);
      return settings;
    },

    async savedAt(): Promise<number> {
      const row = await db.query.platformSettings.findFirst({
        columns: { updatedAt: true },
        where: eq(schema.platformSettings.id, PLATFORM_SETTINGS_ID),
      });
      return row?.updatedAt.getTime() ?? 0;
    },

    async update(actor: Actor, patch: PlatformSettingsPatch): Promise<PlatformSettings> {
      if (!isAdmin(actor)) throw new ForbiddenError();
      if (patch.basedOn !== undefined && (await this.savedAt()) !== patch.basedOn) {
        throw new ValidationError(
          "The settings were saved by someone else since this page opened. Reload the page, then save again.",
        );
      }

      const set: Partial<typeof schema.platformSettings.$inferInsert> = {};
      const errors: FieldError[] = [];
      const text = (
        key: "orgName" | "shortName" | "orgFullName" | "tagline" | "contactEmail" | "facebookUrl",
        valid?: (value: string) => boolean,
        refusal = "",
      ) => {
        if (patch[key] === undefined) return;
        const value = patch[key]?.trim() || null;
        if (value && valid && !valid(value)) errors.push({ id: key, text: refusal });
        set[key] = value;
      };
      const whole = (
        key: "foundingYear" | "defaultAbstractWordLimit" | "activeMonths" | "deletedRecordYears",
        name: string,
        min: number,
        max: number,
      ) => {
        const value = patch[key];
        if (value === undefined) return;
        if (value !== null && !(Number.isInteger(value) && value >= min && value <= max)) {
          errors.push({ id: key, text: `${name} must be a whole number from ${min} to ${max}.` });
        }
        Object.assign(set, { [key]: value });
      };
      text("orgName");
      text("shortName");
      text("orgFullName");
      text("tagline");
      whole("foundingYear", "Founding year", 1800, 2200);
      text("contactEmail", isEmail, "Enter a valid contact email.");
      text("facebookUrl", isHttpUrl, "Enter the whole Facebook address, starting with https://.");
      if (patch.footerLinks !== undefined) {
        const links = cleanFooterLinks(patch.footerLinks);
        for (const link of links.filter(({ url }) => !isSafeLink(url))) {
          errors.push({
            id: "footer",
            text: `The ${link.label} link needs a whole web address, or a path that starts with /.`,
          });
        }
        set.footerLinks = JSON.stringify(links);
      }
      whole("defaultAbstractWordLimit", "The default word limit", 1, WORD_LIMIT_MAX);
      whole("activeMonths", "Active months", 1, 240);
      whole("deletedRecordYears", "Years to keep a record", 1, 100);
      if (patch.refundsEndAtEarlyDeadline !== undefined) {
        set.refundsEndAtEarlyDeadline = patch.refundsEndAtEarlyDeadline;
      }
      if (patch.showArchiveCharts !== undefined) set.showArchiveCharts = patch.showArchiveCharts;
      const fact = (
        key: "timeZone" | "parentOrgName" | "parentOrgUrl" | "stateName" | "stateCode",
        fallback: string,
        read: (value: string) => string | null = (value) => value,
        refusal = "",
      ) => {
        if (patch[key] === undefined) return;
        const value = read(patch[key].trim() || fallback);
        if (value === null) errors.push({ id: key, text: refusal });
        else set[key] = value;
      };
      fact(
        "timeZone",
        DEFAULT_TIME_ZONE,
        ianaZone,
        "Enter a time zone name such as America/Chicago.",
      );
      fact("parentOrgName", DEFAULT_PARENT_ORG_NAME);
      fact(
        "parentOrgUrl",
        DEFAULT_PARENT_ORG_URL,
        (url) => (isHttpUrl(url) ? url : null),
        "Enter the whole web address, starting with https://.",
      );
      fact("stateName", DEFAULT_STATE_NAME);
      fact(
        "stateCode",
        DEFAULT_STATE_CODE,
        (code) => (/^[a-z]{2}$/i.test(code) ? code.toUpperCase() : null),
        "Enter the state's two letters, such as TX.",
      );
      if (errors.length > 0) throw new FieldErrors(errors);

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
