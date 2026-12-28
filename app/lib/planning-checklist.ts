// The checklist and the budget lines a new plan can start from: the jobs and the budget sheet the branch has planned its
// meetings with, plus the pages this site has for them. Lead times fit a branch that meets every six months.
import { daysFrom, type PlanArea } from "./planning";
import { addDays } from "@dustinedwards/site-runtime/time";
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
  /** The site does this itself at the `from` date, so once that date has passed the task loads as done. */
  auto?: true;
  page?: string;
  steps?: string[];
}

const CHECKLIST: Record<PlanArea, Item[]> = {
  timeline: [
    {
      title: "Open abstract submission",
      before: 120,
      from: ["submissionOpensAt", 0],
      auto: true,
      page: "settings",
    },
    {
      title: "Open registration",
      before: 120,
      from: ["registrationOpensAt", 0],
      auto: true,
      page: "settings",
    },
    { title: "Email the announcement", before: 118, from: ["registrationOpensAt", 2] },
    {
      title: "Email a reminder of the abstract deadline",
      before: 52,
      from: ["submissionDeadline", -7],
    },
    {
      title: "Close abstract submission",
      before: 45,
      from: ["submissionDeadline", 0],
      auto: true,
      page: "settings",
    },
    {
      title: "Meet with the organizers to choose speakers",
      before: 32,
      from: ["reviewDeadline", 1],
      page: "decisions",
    },
    {
      title: "Email acceptances and declines",
      before: 30,
      from: ["reviewDeadline", 3],
      page: "decisions",
    },
    {
      title: "Close registration",
      before: 14,
      from: ["registrationClosesAt", 0],
      auto: true,
      page: "settings",
    },
    { title: "Post the final program", before: 14, page: "program" },
    { title: "Post the abstract book", before: 10, page: "book" },
  ],
  setup: [
    { title: "Contact the co-organizers", before: 180, page: "roles" },
    { title: "Set the meeting dates", before: 175, page: "settings" },
    {
      title: "Confirm the registration settings",
      before: 130,
      from: ["registrationOpensAt", -7],
      page: "fees",
      steps: ["Fees and early prices", "Opening and closing dates", "Payment instructions"],
    },
    {
      title: "Confirm the abstract settings",
      before: 130,
      from: ["submissionOpensAt", -7],
      page: "categories",
      steps: ["Categories", "Deadline and word limit"],
    },
    { title: "Update the website", before: 125, steps: ["Home page", "Registration page"] },
  ],
  venue: [
    { title: "Confirm the rooms are booked", before: 165, page: "plan-venue" },
    { title: "Contact hotels for a group rate", before: 140, page: "plan-venue" },
    { title: "Contact parking", before: 45, page: "plan-venue" },
    {
      title: "Confirm the chairs and tables",
      before: 14,
      page: "plan-venue",
      steps: ["Count the registrations", "Submit the table arrangement"],
    },
  ],
  food: [
    { title: "Contact the caterer and choose the menu", before: 60, page: "plan-venue" },
    {
      title: "Update the menu and amounts from the registrations",
      before: 10,
      page: "plan-venue",
      steps: ["Headcounts", "Dietary needs"],
    },
  ],
  money: [
    { title: "Draft the budget", before: 160, page: "plan-budget" },
    { title: "Invite sponsors", before: 140, page: "sponsors" },
  ],
  speakers: [
    { title: "Invite the keynote speakers", before: 140, page: "speakers" },
    { title: "Invite the session speakers", before: 90, page: "speakers" },
    { title: "Invite the session moderators", before: 28, page: "program" },
  ],
  abstracts: [
    { title: "Invite reviewers", before: 60, from: ["submissionDeadline", -14], page: "reviewers" },
    { title: "Assign reviewers", before: 43, from: ["submissionDeadline", 2], page: "reviewers" },
    { title: "Finish the reviews", before: 33, from: ["reviewDeadline", 0], page: "reviewers" },
    { title: "Invite judges", before: 35, page: "judging" },
    { title: "Assign judges", before: 10, page: "judging" },
  ],
  registration: [
    { title: "Follow up on unpaid registrations", before: 21, page: "registrations" },
    { title: "Schedule the volunteers", before: 21 },
    { title: "Print the name badges", before: 5, page: "badges" },
  ],
  program: [
    { title: "Create the program", before: 28, page: "program" },
    { title: "Create the abstract book", before: 25, page: "book" },
    { title: "Email presenters their times", before: 14, page: "presenters" },
    { title: "Add QR codes to the program and the abstract book", before: 14 },
    { title: "Create the opening slides", before: 7 },
  ],
  meeting: [
    { title: "Check in attendees", before: 0, page: "check-in" },
    { title: "Collect the judges' scores", after: 0, page: "results" },
    { title: "Present the awards", after: 0, page: "certificates" },
  ],
  after: [
    { title: "Share the certificates", after: 7, page: "certificates" },
    { title: "Record who served", after: 14, page: "served" },
    { title: "Enter the actual costs", after: 30, page: "plan-budget" },
  ],
};

/** The checklist with each task's due day worked out from the meeting's dates; null while the meeting has no start. */
export function checklistFor(dates: MeetingDates, now = new Date()) {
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
  const passed = (item: Item) => {
    const at = item.from && dates[item.from[0]];
    return at && at <= now ? at : null;
  };
  return (Object.entries(CHECKLIST) as [PlanArea, Item[]][]).flatMap(([area, items]) =>
    items.map((item, i) => ({
      area,
      title: item.title,
      dueOn: dueOn(item),
      doneAt: (item.auto && passed(item)) || null,
      page: item.page ?? null,
      steps: item.steps?.map((title) => ({ title, done: false })) ?? null,
      sortOrder: i,
    })),
  );
}

const FOR_ALL = null;
const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });

/**
 * The lines of the branch's budget sheet, without prices: catering for each day of the meeting, then what is bought. A
 * line for one per person has no quantity. Registration income and PayPal's fees come from the records.
 */
export function commonLines(startsAt: Date | null, endsAt: Date | null) {
  const start = meetingDay(startsAt);
  const days = start ? daysFrom(start, meetingDay(endsAt) ?? start) : [];
  const headings = days.map((day) => `${WEEKDAY.format(new Date(`${day}T12:00:00Z`))} Catering`);
  const line = (
    kind: "income" | "expense",
    section: string | null,
    label: string,
    quantity: number | null = 1,
    taxed = false,
  ) => ({ kind, section, label, quantity, taxed });
  return [
    line("income", null, "Sponsors"),
    line("income", null, "Branch funds"),
    line("expense", null, "Venue"),
    line("expense", null, "Speaker travel and lodging"),
    line("expense", null, "Awards"),
    ...(headings.length > 0 ? headings : ["Catering"]).flatMap((heading) => [
      line("expense", heading, "Coffee", 1, true),
      line("expense", heading, "Tea", 1, true),
      line("expense", heading, "Water", 1, true),
      line("expense", heading, "Lunch", FOR_ALL, true),
      line("expense", heading, "Dinner", FOR_ALL, true),
      line("expense", heading, "Administrative fee"),
    ]),
    line("expense", "Purchases", "Lanyards", FOR_ALL, true),
    line("expense", "Purchases", "Name badge inserts", FOR_ALL, true),
  ].map((own, sortOrder) => ({ ...own, sortOrder }));
}
