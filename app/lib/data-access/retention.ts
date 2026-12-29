import { and, eq, exists, inArray, isNotNull, lt, notLike, or, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import { REFUND_WAIVER_NOTE } from "../registration-money";
import type { DB } from "./core";
import {
  CONTACT_MESSAGE_MONTHS,
  DEFAULT_DELETED_RECORD_YEARS,
  SENSITIVE_DAYS_AFTER_MEETING,
} from "../retention-periods";

const DAY = 86_400_000;
/** The stages that mean a meeting has been held and closed: an undated one is then dated by when it was created. */
const FINISHED = ["complete", "archived"] as const;
/** The stages whose own date says when it was held: the program is out, or it is done. */
const HELD = ["scheduled", ...FINISHED] as const;
/** The address a blanked registration carries: its own id keeps it unique within the meeting. */
const BLANK_DOMAIN = "@deleted.invalid";

// Registrations of meetings held before a time. The meeting's own date decides once its program is out: its end, or its
// start when it has no end date, so a meeting left "scheduled" after it was held counts too. A meeting still being set
// up (draft, registration, submission, review) does not, so a date typed wrongly on one (a year off, say) never clears
// the details of people about to arrive. A complete or archived meeting with no dates at all is dated by when it was
// created, so its rows do not stay for good.
const heldBefore = (time: number) =>
  sql`${schema.registration.editionId} in (select ${schema.edition.id} from ${schema.edition} where ${inArray(schema.edition.status, HELD)} and coalesce(${schema.edition.meetingEndsAt}, ${schema.edition.meetingStartsAt}, case when ${inArray(schema.edition.status, FINISHED)} then ${schema.edition.createdAt} end) < ${time})`;

// The daily prune, a machine caller like the payment webhook: no acting user, run by the cron
// (app/lib/cron.server.ts). Safe to repeat.
export function createRetention(db: DB) {
  return {
    async prune(now = new Date()) {
      const sensitiveBefore = now.getTime() - SENSITIVE_DAYS_AFTER_MEETING * DAY;
      const messagesBefore = new Date(now);
      messagesBefore.setUTCMonth(messagesBefore.getUTCMonth() - CONTACT_MESSAGE_MONTHS);

      const over = heldBefore(sensitiveBefore);
      const registrations = await db
        .update(schema.registration)
        .set({ dietary: null, accessNeeds: null, emergencyContact: null })
        .where(
          and(
            over,
            or(
              isNotNull(schema.registration.dietary),
              isNotNull(schema.registration.accessNeeds),
              isNotNull(schema.registration.emergencyContact),
            ),
          ),
        )
        .returning({ id: schema.registration.id, editionId: schema.registration.editionId });
      // Someone who deleted their account: the name and email stay with the payment record for the years the platform
      // sets, counted from the meeting, and then the registration names no one. What was registered for and what was
      // paid stay, so the meeting's counts and money still add up.
      const [platform] = await db
        .select({ years: schema.platformSettings.deletedRecordYears })
        .from(schema.platformSettings)
        .limit(1);
      const recordsBefore = new Date(now);
      recordsBefore.setUTCFullYear(
        recordsBefore.getUTCFullYear() - (platform?.years ?? DEFAULT_DELETED_RECORD_YEARS),
      );
      const toBlank = and(
        heldBefore(recordsBefore.getTime()),
        isNotNull(schema.registration.accountDeletedAt),
        notLike(schema.registration.email, `%${BLANK_DOMAIN}`),
      );
      // The ledger's words name people too (a hand-over's from and to, an organizer's note): both go in one batch, the
      // ledger first, while the registration still says it is due.
      const [, blanked] = await db.batch([
        db
          .update(schema.registrationEntry)
          // The one note the money is counted by stays: it names no one (registration-ledger.ts).
          .set({
            fromText: null,
            toText: null,
            note: sql`case when ${schema.registrationEntry.note} = ${REFUND_WAIVER_NOTE} then ${schema.registrationEntry.note} end`,
          })
          .where(
            exists(
              db
                .select({ id: schema.registration.id })
                .from(schema.registration)
                .where(
                  and(eq(schema.registration.id, schema.registrationEntry.registrationId), toBlank),
                ),
            ),
          ),
        db
          .update(schema.registration)
          .set({
            firstName: "Deleted",
            lastName: "account",
            email: sql`'removed-' || ${schema.registration.id} || ${BLANK_DOMAIN}`,
            institution: null,
            badgeName: null,
            personId: null,
            adminNote: null,
            checkInCode: null,
          })
          .where(toBlank)
          .returning({ id: schema.registration.id }),
      ]);
      const messages = await db
        .delete(schema.contactMessage)
        .where(lt(schema.contactMessage.createdAt, messagesBefore))
        .returning({ id: schema.contactMessage.id });
      const mail = await db
        .delete(schema.sentEmail)
        .where(lt(schema.sentEmail.createdAt, messagesBefore))
        .returning({ id: schema.sentEmail.id });
      return {
        registrations: registrations.length,
        blanked: blanked.length,
        messages: messages.length,
        mail: mail.length,
        // Which meetings were cleared, so a prune that reaches one it should not shows in the log.
        editions: [...new Set(registrations.map((r) => r.editionId))],
      };
    },
  };
}
