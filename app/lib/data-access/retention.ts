import { and, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import * as schema from "../../db/schema";
import type { DB } from "./core";

/** Dietary, access and emergency-contact details are kept this long after the meeting ends (app/routes/privacy.tsx). */
const SENSITIVE_DAYS_AFTER_MEETING = 90;
/** Contact messages and the log of mail sent are kept this long (app/routes/privacy.tsx). */
const CONTACT_MESSAGE_MONTHS = 12;

const DAY = 86_400_000;
/** The stages that mean a meeting has been held and closed: an undated one is then dated by when it was created. */
const FINISHED = ["complete", "archived"] as const;
/** The stages whose own date says when it was held: the program is out, or it is done. */
const HELD = ["scheduled", ...FINISHED] as const;

// The daily prune, a machine caller like the payment webhook: no acting user, run by the cron
// (app/lib/cron.server.ts). Safe to repeat.
export function createRetention(db: DB) {
  return {
    async prune(now = new Date()) {
      const sensitiveBefore = now.getTime() - SENSITIVE_DAYS_AFTER_MEETING * DAY;
      const messagesBefore = new Date(now);
      messagesBefore.setUTCMonth(messagesBefore.getUTCMonth() - CONTACT_MESSAGE_MONTHS);

      // The meeting's own date decides once its program is out: its end, or its start when it has no end date, so a
      // meeting left "scheduled" after it was held is pruned too. A meeting still being set up (draft, registration,
      // submission, review) is not, so a date typed wrongly on one (a year off, say) never clears the details of people
      // about to arrive. A complete or archived meeting with no dates at all is dated by when it was created, so its
      // rows do not stay for good.
      const over = sql`${schema.registration.editionId} in (select ${schema.edition.id} from ${schema.edition} where ${inArray(schema.edition.status, HELD)} and coalesce(${schema.edition.meetingEndsAt}, ${schema.edition.meetingStartsAt}, case when ${inArray(schema.edition.status, FINISHED)} then ${schema.edition.createdAt} end) < ${sensitiveBefore})`;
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
