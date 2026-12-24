// The checklist and the budget lines a new plan can start from. Lead times follow published conference timelines
// (NCTE's sample timeline, the CARLA organizing timeline, Exordo's planning guide), shortened to fit a branch that meets
// every six months, and each task is one this site has a page for or an organizer does by hand.
import { addDays, type PlanArea } from "./planning";
import { meetingDay } from "./format";

/** The dates a meeting has of its own: a task about one of them is due by it, not by a guess. */
type MeetingDates = {
  registrationOpensAt: Date | null;
  registrationClosesAt: Date | null;
  submissionOpensAt: Date | null;
  submissionDeadline: Date | null;
  reviewDeadline: Date | null;
  meetingStartsAt: Date | null;
  meetingEndsAt: Date | null;
};

interface Item {
  title: string;
  /** Days before the meeting starts. */
  before?: number;
  /** Days after the meeting ends. */
  after?: number;
  /** One of the meeting's own dates, with days added, used instead of `before` once that date is set. */
  from?: [keyof MeetingDates, number];
  page?: string;
}

const CHECKLIST: Record<PlanArea, Item[]> = {
  venue: [
    { title: "Set the meeting dates", before: 180, page: "settings" },
    { title: "Book the venue and sign the contract", before: 165, page: "plan-venue" },
    { title: "Hold a block of hotel rooms", before: 140, page: "plan-venue" },
    { title: "Choose rooms for talks, posters, and meals", before: 60, page: "plan-venue" },
    { title: "Confirm projectors, microphones, and poster boards", before: 21, page: "plan-venue" },
    { title: "Print signs", before: 14 },
    { title: "Walk through the rooms with the venue", before: 7, page: "plan-venue" },
  ],
  money: [
    { title: "Draft the budget", before: 160, page: "plan-budget" },
    { title: "Set registration fees", before: 145, page: "fees" },
    { title: "Invite sponsors", before: 140 },
    { title: "List confirmed sponsors", before: 45, page: "sponsors" },
  ],
  speakers: [
    { title: "Invite speakers", before: 140, page: "speakers" },
    { title: "Collect talk titles and bios", before: 60, page: "speakers" },
    { title: "Arrange speaker travel and lodging", before: 45 },
    { title: "Send speakers their time, room, and equipment", before: 14 },
  ],
  abstracts: [
    {
      title: "Set abstract categories",
      before: 130,
      from: ["submissionOpensAt", -7],
      page: "categories",
    },
    {
      title: "Open abstract submission",
      before: 120,
      from: ["submissionOpensAt", 0],
      page: "settings",
    },
    {
      title: "Recruit reviewers",
      before: 75,
      from: ["submissionDeadline", -30],
      page: "reviewers",
    },
    {
      title: "Remind authors of the abstract deadline",
      before: 52,
      from: ["submissionDeadline", -7],
    },
    {
      title: "Close abstract submission",
      before: 45,
      from: ["submissionDeadline", 0],
      page: "settings",
    },
    { title: "Assign reviewers", before: 43, from: ["submissionDeadline", 2], page: "reviewers" },
    { title: "Finish reviews", before: 33, from: ["reviewDeadline", 0], page: "reviewers" },
    {
      title: "Send decisions to authors",
      before: 30,
      from: ["reviewDeadline", 3],
      page: "decisions",
    },
  ],
  registration: [
    { title: "Open registration", before: 120, from: ["registrationOpensAt", 0], page: "settings" },
    { title: "Announce the meeting", before: 118, from: ["registrationOpensAt", 2] },
    { title: "Follow up on unpaid registrations", before: 21, page: "registrations" },
    { title: "Recruit check-in volunteers", before: 21 },
    {
      title: "Close registration",
      before: 14,
      from: ["registrationClosesAt", 0],
      page: "settings",
    },
    { title: "Print badges", before: 5, page: "badges" },
  ],
  judging: [
    { title: "Check the judging rubrics", before: 45, page: "rubric" },
    { title: "Recruit judges", before: 35, page: "judging" },
    { title: "Assign judges", before: 10, page: "judging" },
  ],
  program: [
    { title: "Recruit session moderators", before: 30, page: "served" },
    { title: "Build and publish the program", before: 21, page: "program" },
    { title: "Email presenters their times", before: 18, page: "presenters" },
    { title: "Publish the abstract book", before: 10, page: "book" },
  ],
  food: [
    { title: "Choose a caterer and price the menus", before: 75, page: "plan-venue" },
    { title: "Send dietary needs to the caterer", before: 10, page: "plan-venue" },
    { title: "Give the caterer the final headcount", before: 5, page: "plan-venue" },
  ],
  meeting: [
    { title: "Check in attendees", before: 0, page: "check-in" },
    { title: "Collect judges' scores", after: 0, page: "results" },
    { title: "Print and present award certificates", after: 0, page: "certificates" },
  ],
  after: [
    { title: "Share certificates of presentation and attendance", after: 7, page: "certificates" },
    { title: "Thank speakers, sponsors, and volunteers", after: 7 },
    { title: "Record who served", after: 14, page: "served" },
    { title: "Pay bills and send refunds", after: 21, page: "payments" },
    { title: "Enter actual costs in the budget", after: 30, page: "plan-budget" },
    { title: "Write notes for the next organizers", after: 30 },
  ],
};

/** The checklist with each task's due day worked out from the meeting's dates; null while the meeting has no start. */
export function checklistFor(dates: MeetingDates) {
  const start = meetingDay(dates.meetingStartsAt);
  if (!start) return null;
  const end = meetingDay(dates.meetingEndsAt) ?? start;
  const dueOn = (item: Item) => {
    const own = item.from && meetingDay(dates[item.from[0]]);
    if (own && item.from) return addDays(own, item.from[1]);
    return item.after === undefined
      ? addDays(start, -(item.before ?? 0))
      : addDays(end, item.after);
  };
  return (Object.entries(CHECKLIST) as [PlanArea, Item[]][]).flatMap(([area, items]) =>
    items.map((item, i) => ({
      area,
      title: item.title,
      dueOn: dueOn(item),
      page: item.page ?? null,
      sortOrder: i,
    })),
  );
}

/** The budget lines most meetings have, with no amounts. Registration income and PayPal's fees come from the records. */
export const COMMON_LINES = [
  { kind: "income", label: "Sponsors" },
  { kind: "income", label: "Branch funds" },
  { kind: "expense", label: "Venue" },
  { kind: "expense", label: "Food" },
  { kind: "expense", label: "Equipment and poster boards" },
  { kind: "expense", label: "Speaker travel and lodging" },
  { kind: "expense", label: "Awards" },
  { kind: "expense", label: "Printing and supplies" },
] as const;
