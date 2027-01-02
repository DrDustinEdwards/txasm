// A meeting's dated milestones in the order they fall, with the next one marked: the overview's timeline and the admin
// home's "next deadline". No data or server imports, so it runs on both sides of the boundary.
import { deadlinePassed } from "./format";
import { isAttendeeType } from "./fee-types";

type Dated = {
  registrationOpensAt: Date | null;
  registrationClosesAt: Date | null;
  submissionOpensAt: Date | null;
  submissionDeadline: Date | null;
  reviewDeadline: Date | null;
  abstractsPublicAt: Date | null;
  meetingStartsAt: Date | null;
  meetingEndsAt: Date | null;
  /** From the fees, not the meeting's own row (publicTimeline). */
  earlyRegistrationEndsAt?: Date | null;
};

type MilestoneKey =
  | "registrationOpens"
  | "earlyRegistrationEnds"
  | "registrationCloses"
  | "abstractsOpen"
  | "abstractsDue"
  | "reviewsDue"
  | "abstractsPublic"
  | "meetingStarts"
  | "meetingEnds";

export interface Milestone {
  key: MilestoneKey;
  label: string;
  at: Date;
  /** A closing date: something that stops, so someone may need to act before it. */
  deadline: boolean;
  state: "past" | "next" | "later";
}

const SPEC: Array<[MilestoneKey, string, (e: Dated) => Date | null, boolean]> = [
  ["registrationOpens", "Registration Opens", (e) => e.registrationOpensAt, false],
  [
    "earlyRegistrationEnds",
    "Early Registration Ends",
    (e) => e.earlyRegistrationEndsAt ?? null,
    true,
  ],
  ["registrationCloses", "Registration Closes", (e) => e.registrationClosesAt, true],
  ["abstractsOpen", "Abstracts Open", (e) => e.submissionOpensAt, false],
  ["abstractsDue", "Abstracts Due", (e) => e.submissionDeadline, true],
  ["reviewsDue", "Reviews Due", (e) => e.reviewDeadline, true],
  ["abstractsPublic", "Abstracts Public", (e) => e.abstractsPublicAt, false],
  ["meetingStarts", "Meeting Starts", (e) => e.meetingStartsAt, false],
  ["meetingEnds", "Meeting Ends", (e) => e.meetingEndsAt, false],
];

/** Every date the meeting has, earliest first; exactly one is "next" (the first not yet passed) unless all have passed. */
export function meetingTimeline(edition: Dated, now: Date = new Date()): Milestone[] {
  const dated = SPEC.flatMap(([key, label, read, deadline]) => {
    const at = read(edition);
    return at ? [{ key, label, at, deadline }] : [];
  }).sort((a, b) => a.at.getTime() - b.at.getTime());
  const nextAt = dated.findIndex((m) => !deadlinePassed(m.at, now));
  return dated.map((m, i) => ({
    ...m,
    state: i < (nextAt === -1 ? dated.length : nextAt) ? "past" : i === nextAt ? "next" : "later",
  }));
}

type EarlyFee = {
  kind: string;
  sponsor?: boolean;
  active: boolean;
  earlyAmountCents: number | null;
  earlyUntil: Date | null;
};

// Fees can end their early price on different days: the first still ahead is the one to act on, else the last.
function earlyRegistrationEnd(fees: readonly EarlyFee[], now: Date): Date | null {
  const dates = fees
    .flatMap((f) =>
      isAttendeeType(f) && f.active && f.earlyAmountCents !== null && f.earlyUntil
        ? [f.earlyUntil]
        : [],
    )
    .sort((a, b) => a.getTime() - b.getTime());
  return dates.find((at) => !deadlinePassed(at, now)) ?? dates.at(-1) ?? null;
}

/** The dates anyone may read, with the early rate's end from the fees: the organizers' own dates are left out. */
export function publicTimeline(
  edition: Dated,
  fees: readonly EarlyFee[],
  now: Date = new Date(),
): Milestone[] {
  return meetingTimeline(
    {
      ...edition,
      registrationOpensAt: null,
      reviewDeadline: null,
      abstractsPublicAt: null,
      earlyRegistrationEndsAt: earlyRegistrationEnd(fees, now),
    },
    now,
  );
}

/** The next closing date still ahead (registration closes, abstracts due, reviews due), or null. */
export function nextDeadline(edition: Dated, now: Date = new Date()): Milestone | null {
  return (
    meetingTimeline(edition, now).find((m) => m.deadline && !deadlinePassed(m.at, now)) ?? null
  );
}
