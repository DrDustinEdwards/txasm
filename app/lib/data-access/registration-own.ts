import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { ATTENDEE_LIMITS, EDITION_STATUSES } from "../vocab";
import {
  type Actor,
  clipText,
  type DB,
  DeadlinePassedError,
  ForbiddenError,
  runsRegistrations,
  NotFoundError,
  ValidationError,
} from "./core";
import { deadlinePassed } from "../format";
import { refundOwedCentsOf } from "../registration-money";
import { pastRefundDeadline } from "./registration-save";
import { guardedUpdate, runGuarded, summaryOf } from "./registration-ledger";
import { controls, handedOver, isAttendee } from "./registration-attendee";
import { registrationWindow } from "./registrations";

type Edition = typeof schema.edition.$inferSelect;

/** What a registrant may change after registering: their own answers, never the type, the email or the payment. */
export interface AnswersInput {
  institution?: string | null;
  badgeName?: string | null;
  dietary?: string | null;
  accessNeeds?: string | null;
  emergencyContact?: string | null;
  photoOk: boolean;
}

/**
 * When a registrant may still change their answers: until the date the organizers set, else until the meeting starts,
 * else until the meeting is complete. Returns the cutoff (null when there is none but the stage) and whether it has passed.
 */
export function answersWindow(
  ed: Pick<Edition, "status" | "meetingStartsAt">,
  editsUntil: Date | null,
  now = Date.now(),
): { until: Date | null; open: boolean } {
  const until = editsUntil ?? ed.meetingStartsAt;
  if (EDITION_STATUSES.indexOf(ed.status) >= EDITION_STATUSES.indexOf("complete")) {
    return { until, open: false };
  }
  return { until, open: until === null || !deadlinePassed(until, now) };
}

// What a person does with a registration they made, after registering: change their answers while the window is open,
// and read their receipt. An organizer may read any.
export function createRegistrationOwn(db: DB) {
  const settingOf = async (editionId: string) =>
    (
      await db.query.registrationSetting.findFirst({
        where: eq(schema.registrationSetting.editionId, editionId),
      })
    )?.editsUntil ?? null;

  const editionOf = async (editionId: string) => {
    const ed = await db.query.edition.findFirst({ where: eq(schema.edition.id, editionId) });
    if (!ed) throw new NotFoundError();
    return ed;
  };

  const ownedBy = async (actor: Actor, registrationId: string) => {
    const row = await db.query.registration.findFirst({
      where: eq(schema.registration.id, registrationId),
    });
    // The account that made it keeps its receipt even once the registration is handed to the person it is for; so does
    // that person, and the meeting's organizers.
    const holds =
      !!row && (runsRegistrations(actor, row.editionId) || (await controls(db, actor, row)));
    if (!row || (!holds && row.registeredById !== actor.userId)) throw new NotFoundError();
    // Once handed over, the person who made it reads the money, not the new holder's details.
    return holds
      ? row
      : {
          ...row,
          firstName: "Handed over",
          lastName: "",
          email: "",
          institution: null,
          paymentRef: null,
        };
  };

  return {
    /** The window for a meeting's registrants, and the date the organizers set (null when they set none). */
    async answersWindow(editionId: string, now = Date.now()) {
      const [edition, editsUntil] = await Promise.all([editionOf(editionId), settingOf(editionId)]);
      return {
        ...answersWindow(edition, editsUntil, now),
        setting: editsUntil,
        // Whether registration is open: while it is, the person who registered may change the registration itself.
        registration: registrationWindow(edition, now),
      };
    },

    /** A chair sets the date after which registrants cannot change their answers; null goes back to the meeting's start. */
    async setEditsUntil(actor: Actor, editionId: string, until: Date | null) {
      if (!runsRegistrations(actor, editionId)) throw new ForbiddenError();
      await editionOf(editionId);
      await db
        .insert(schema.registrationSetting)
        .values({ editionId, editsUntil: until })
        .onConflictDoUpdate({
          target: schema.registrationSetting.editionId,
          set: { editsUntil: until },
        });
    },

    /**
     * The person who made a registration, or the person it is for (another account made it for their proved address),
     * changes their answers while the window is open. Those answers are about the attendee; nothing else is theirs.
     */
    async updateAnswers(
      actor: Actor,
      registrationId: string,
      input: AnswersInput,
      now = Date.now(),
    ) {
      const row = await db.query.registration.findFirst({
        where: eq(schema.registration.id, registrationId),
      });
      if (!row || (!(await controls(db, actor, row)) && !(await isAttendee(db, actor, row)))) {
        throw new NotFoundError();
      }
      if (row.status !== "active") {
        throw new ValidationError("A canceled registration cannot be changed.");
      }
      const win = answersWindow(
        await editionOf(row.editionId),
        await settingOf(row.editionId),
        now,
      );
      if (!win.open) {
        throw new DeadlinePassedError("Answers can no longer be changed for this meeting.");
      }
      // Held to the row as read: answers never land on a registration handed to someone else meanwhile.
      await runGuarded(
        db,
        guardedUpdate(db, row, {
          institution: clipText(input.institution, ATTENDEE_LIMITS.institution),
          badgeName: clipText(input.badgeName, ATTENDEE_LIMITS.badgeName),
          dietary: clipText(input.dietary, ATTENDEE_LIMITS.dietary),
          accessNeeds: clipText(input.accessNeeds, ATTENDEE_LIMITS.accessNeeds),
          emergencyContact: clipText(input.emergencyContact, ATTENDEE_LIMITS.emergencyContact),
          photoOk: input.photoOk,
        }),
      );
    },

    /** What the account registered and handed over to the person it was for: only what its receipt needs. */
    handedOver: (actor: Actor) => handedOver(db, actor),

    /** A registration with its lines and meeting, for its receipt: the person who made it, or a chair of its meeting. */
    async receipt(actor: Actor, registrationId: string) {
      const row = await ownedBy(actor, registrationId);
      const [edition, items] = await Promise.all([
        editionOf(row.editionId),
        db
          .select()
          .from(schema.registrationItem)
          .where(eq(schema.registrationItem.registrationId, row.id)),
      ]);
      const money = await summaryOf(db, row);
      return {
        registration: {
          ...row,
          items,
          paymentsCents: money.paymentsCents,
          receivedCents: money.receivedCents,
          refundOwedCents: refundOwedCentsOf(row, money.receivedCents, pastRefundDeadline(row)),
          keptCents: money.keptCents,
          waivedCents: money.waivedCents,
        },
        edition,
      };
    },
  };
}
