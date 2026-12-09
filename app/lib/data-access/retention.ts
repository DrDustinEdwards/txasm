import { and, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { DB } from "./core";

/** Dietary, access and emergency-contact details are kept this long after the meeting ends (app/routes/privacy.tsx). */
const SENSITIVE_DAYS_AFTER_MEETING = 90;
/** Contact messages and the log of mail sent are kept this long (app/routes/privacy.tsx). */
const CONTACT_MESSAGE_MONTHS = 12;

const DAY = 86_400_000;
/** The meeting stages whose details may be pruned: it has been held and closed. */
const FINISHED = ["complete", "archived"] as const;

// The daily prune, a machine caller like the payment webhook: no acting user, run by the cron
// (app/lib/cron.server.ts). Safe to repeat.
export function createRetention(db: DB) {
  return {
    async prune(now = new Date()) {
      const sensitiveBefore = now.getTime() - SENSITIVE_DAYS_AFTER_MEETING * DAY;
      const messagesBefore = new Date(now);
      messagesBefore.setUTCMonth(messagesBefore.getUTCMonth() - CONTACT_MESSAGE_MONTHS);

      // Only a meeting that is complete or archived, so a date typed wrongly on one still being run (a year off, say)
      // never clears the details of people about to arrive. A meeting with no end date is dated by its start.
      const over = sql`${schema.registration.editionId} in (select ${schema.edition.id} from ${schema.edition} where ${inArray(schema.edition.status, FINISHED)} and coalesce(${schema.edition.meetingEndsAt}, ${schema.edition.meetingStartsAt}) < ${sensitiveBefore})`;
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
        messages: messages.length,
        mail: mail.length,
        // Which meetings were cleared, so a prune that reaches one it should not shows in the log.
        editions: [...new Set(registrations.map((r) => r.editionId))],
      };
    },
  };
}
