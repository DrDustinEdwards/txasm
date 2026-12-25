// A program session's day, the clock times typed on it, and when its place among the others can be changed by hand. Pure,
// so the builder's forms and the data layer agree.
import { isoDay } from "@drdustinedwards/site-helpers/xml";
import { centralDay, MEETING_ZONE } from "./format";
import { toDateTimeLocal } from "capsomer/behavior/field";

/** The day a session is on (yyyy-mm-dd): the one typed, else its start's in Central. Null with neither. */
export const sessionDay = (session: { sessionDate: Date | null; startsAt: Date | null }) =>
  isoDay(session.sessionDate) || (session.startsAt ? centralDay(session.startsAt) : null);

/** A moment as a time field holds it: "14:30", Central; "" for none. */
export const clockOf = (at: Date | null) =>
  at ? toDateTimeLocal(at, MEETING_ZONE).slice(11, 16) : "";

type Placed = { startsAt: Date | null; location: string | null };

/** Whether two neighbors on a day stand in the order a chair chose: a time comes first, then a room, and only then that. */
export const orderedByHand = (a: Placed | undefined, b: Placed | undefined): boolean =>
  !!a &&
  !!b &&
  a.startsAt?.getTime() === b.startsAt?.getTime() &&
  (a.startsAt === null || a.location === b.location);
