import { and, asc, eq } from "drizzle-orm";
import { inList } from "@dustinedwards/site-runtime/d1";
import * as schema from "../../db/schema";
import { DEFAULT_BADGE_SHEET_ID, cleanOffset, isBadgeSheetId } from "../badge-sheets";
import type { BadgeRow } from "../badge-select";
import { ensureCheckInCodes } from "./check-in";
import { type Actor, type DB, ForbiddenError, runsRegistrations, ValidationError } from "./core";

export interface BadgeSettings {
  sheet: string;
  /** The printer's fine adjustment across and down, in hundredths of an inch. */
  offsetX: number;
  offsetY: number;
}

// Printing a meeting's name badges (the tool at /admin/editions/:id/badges): the stock and fine adjustment the meeting
// remembers, who is on the list, the check-in code each printed badge's QR holds, and when each badge was printed.
// Everything here is the registration team's (runsRegistrations).
export function createBadges(db: DB) {
  return {
    /** The stock and fine adjustment this meeting last used; Avery 5390 and no adjustment before it has used any. */
    async settings(actor: Actor, editionId: string): Promise<BadgeSettings> {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      const row = await db.query.editionBadgeSetting.findFirst({
        where: eq(schema.editionBadgeSetting.editionId, editionId),
      });
      return row
        ? { sheet: row.sheet, offsetX: row.offsetX, offsetY: row.offsetY }
        : { sheet: DEFAULT_BADGE_SHEET_ID, offsetX: 0, offsetY: 0 };
    },

    /** Remembers the stock and fine adjustment for the next print. */
    async saveSettings(actor: Actor, editionId: string, input: BadgeSettings) {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      if (!isBadgeSheetId(input.sheet))
        throw new ValidationError("Choose one of the listed sheets.");
      const set = {
        sheet: input.sheet,
        offsetX: cleanOffset(input.offsetX),
        offsetY: cleanOffset(input.offsetY),
      };
      await db
        .insert(schema.editionBadgeSetting)
        .values({ editionId, ...set })
        .onConflictDoUpdate({ target: schema.editionBadgeSetting.editionId, set });
    },

    /** The meeting's active registrations in surname order, with when each badge was last printed. Writes nothing. */
    async list(actor: Actor, editionId: string): Promise<BadgeRow[]> {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      const rows = await db
        .select({
          id: schema.registration.id,
          firstName: schema.registration.firstName,
          lastName: schema.registration.lastName,
          badgeName: schema.registration.badgeName,
          institution: schema.registration.institution,
          categoryLabel: schema.registration.categoryLabel,
          categoryId: schema.registration.categoryId,
          createdAt: schema.registration.createdAt,
          badgePrintedAt: schema.registration.badgePrintedAt,
        })
        .from(schema.registration)
        .where(
          and(
            eq(schema.registration.editionId, editionId),
            eq(schema.registration.status, "active"),
          ),
        )
        .orderBy(asc(schema.registration.lastName), asc(schema.registration.firstName));
      return rows.map((row) => ({
        id: row.id,
        firstName: row.firstName,
        lastName: row.lastName,
        badgeName: row.badgeName,
        institution: row.institution,
        category: row.categoryLabel,
        categoryId: row.categoryId,
        registeredAt: row.createdAt.getTime(),
        printedAt: row.badgePrintedAt?.getTime() ?? null,
      }));
    },

    /**
     * The check-in code of each of these registrations (active ones of this meeting only), in the order given. A
     * registration that has none gets one now, the same code its owner's ticket will show: that is the only write, once
     * per registration, and none for a registration that already has one.
     */
    async codes(
      actor: Actor,
      editionId: string,
      ids: readonly string[],
    ): Promise<Map<string, string>> {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      if (ids.length === 0) return new Map();
      const rows = await db
        .select({ id: schema.registration.id, checkInCode: schema.registration.checkInCode })
        .from(schema.registration)
        .where(
          and(
            eq(schema.registration.editionId, editionId),
            eq(schema.registration.status, "active"),
            inList(schema.registration.id, ids),
          ),
        );
      return ensureCheckInCodes(db, rows);
    },

    /** Records that these registrations' badges were just printed. Registrations of another meeting are left alone. */
    async markPrinted(actor: Actor, editionId: string, ids: readonly string[]) {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      if (ids.length === 0) return;
      await db
        .update(schema.registration)
        .set({ badgePrintedAt: new Date() })
        .where(
          and(
            eq(schema.registration.editionId, editionId),
            // A registration canceled since the sheet was made has no badge to count as printed.
            eq(schema.registration.status, "active"),
            inList(schema.registration.id, ids),
          ),
        );
    },
  };
}
