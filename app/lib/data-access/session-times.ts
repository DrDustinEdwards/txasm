// The times typed on the program, in Central, as the moments D1 stores, and the rules a session's times keep.
import { fromDateTimeLocal, toDateTimeLocal } from "capsomer/behavior/field";
import { centralDay, MEETING_ZONE, MEETING_ZONE_NAME } from "../format";
import { sessionDay } from "../session-clock";
import { ValidationError } from "./core";

// A typed Central wall-clock time as the instant it names. The hour daylight saving skips in March (2:30 AM on the
// second Sunday) reads back as another, so it is refused, in words, rather than quietly moved an hour.
export function centralMoment(typed: string): Date {
  const moment = fromDateTimeLocal(typed, MEETING_ZONE);
  if (!moment) throw new ValidationError("Enter a valid date and time.");
  if (toDateTimeLocal(moment, MEETING_ZONE) !== typed.slice(0, 16)) {
    throw new ValidationError(
      `That time does not exist in ${MEETING_ZONE_NAME}: the clocks skip from 2:00 AM to 3:00 AM that day. Choose another time.`,
    );
  }
  return moment;
}

// What a session's times must be to make a program: on one day, which is a day of the meeting (a day either side is let
// through), and ending after it starts.
const DAY_MS = 86_400_000;
const dayOf = (date: Date) => Math.floor(date.getTime() / DAY_MS);

export function checkSessionTimes(
  edition: { meetingStartsAt: Date | null; meetingEndsAt: Date | null },
  times: { sessionDate: Date | null; startsAt: Date | null; endsAt: Date | null },
) {
  const { startsAt, endsAt } = times;
  if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
    throw new ValidationError("The session has to end after it starts.");
  }
  const day = sessionDay(times) ?? (endsAt && centralDay(endsAt));
  if (!day) return;
  const first = edition.meetingStartsAt;
  const last = edition.meetingEndsAt ?? first;
  const at = Date.parse(day) / DAY_MS;
  if (first && last && (at < dayOf(first) - 1 || at > dayOf(last) + 1)) {
    throw new ValidationError(
      "That day is outside the meeting. Check the date, or change the meeting's dates first.",
    );
  }
  if ([startsAt, endsAt].some((moment) => moment && centralDay(moment) !== day)) {
    throw new ValidationError("The session has to start and end on its date.");
  }
}
