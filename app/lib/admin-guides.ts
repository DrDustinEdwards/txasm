import { MEETING_ZONE_NAME } from "./format";
import type { TourStep } from "capsomer/react/tour";
import { EDITION_STATUS_LABELS as STAGE } from "./vocab";

// How to set up and run a meeting, for the Guides page in the admin area (routes/admin.guides.tsx): one guide per part
// of a meeting, in the order it happens. KEEP THIS CURRENT with lib/admin-features: when a page, a button or a rule a
// step names changes, change the step in the same pull request. A step says what to do and where, in one to three
// sentences; `page` is the meeting's page it is done on, by its id in the menu (lib/admin-nav-meeting.ts).
// `show` is the step's Show Me How: a tour (Capsomer's Tour) that points at each control the step names on its page. A
// target is something the page always draws: the page's buttons, a list's parts (below), an id, or a class of ours.
// tests/admin-features.test.ts fails when a target's name is no longer in the code.
type GuideStep = { title: string; text: string; page?: string; show?: TourStep[] };

/** One page's part of a tour: Next on its last step goes on to the next page's part. `page` is the menu id. */
export type TourPage = { page: string; steps: TourStep[] };

const ACTIONS = '[data-tour="actions"]';
const LIST_FIND = ".cap-admin-list-bar";
const LIST_ROW = ".cap-admin-list-action .cap-btn";
const LIST_TICK = ".cap-table tbody input[type=checkbox]";

/** Quick Tour: a chair's walk through a meeting, one or two stops on each of the pages the work happens on. */
export const RUNNING_A_MEETING: TourPage[] = [
  {
    page: "overview",
    steps: [
      {
        target: "#setup-heading",
        title: "Setup",
        text: "What the meeting still needs before it opens. Each line opens the page that finishes it.",
      },
      {
        target: "#status",
        title: "Stage",
        text: "The stage decides what the public can do: register, submit, or read the program. Move it forward here.",
      },
    ],
  },
  {
    page: "registrations",
    steps: [
      {
        target: LIST_FIND,
        title: "Registrations",
        text: "Who has registered, what they paid, and what they need. Search by name or filter the list.",
      },
    ],
  },
  {
    page: "reviewers",
    steps: [
      {
        target: ACTIONS,
        title: "Abstracts",
        text: "Submissions arrive here. Assign reviewers, then decide on Decisions.",
      },
    ],
  },
  {
    page: "program",
    steps: [
      {
        target: '[data-tour="add-day"]',
        title: "Program",
        text: "Add days and sessions, then place the accepted abstracts in them.",
      },
    ],
  },
  {
    page: "check-in",
    steps: [
      {
        target: ".desk-find",
        title: "Check-In",
        text: "On the day, find a person or scan a ticket. Help, at the top, lists every guide.",
      },
    ],
  },
];

export type Guide = {
  id: string;
  title: string;
  /** When in a meeting's life this guide is for. */
  when: string;
  steps: GuideStep[];
};

export const GUIDES: Guide[] = [
  {
    id: "practice",
    title: "Practice First",
    when: "Before you touch a real meeting.",
    steps: [
      {
        title: "Open Your Test Meeting",
        text: "An admin makes a test meeting and adds you as its chair. It is in the meeting switcher at the top of the menu. Everything works in it and nothing counts, so try anything.",
      },
      {
        title: "Invite People to Test",
        text: "Copy the private link from the test meeting's Settings and send it to the people who will play students, reviewers, and judges. Only people with the link, and the people who run the meeting, can open it.",
      },
      {
        title: "Run It End to End",
        text: "Register, pay with the Test Payment button, submit an abstract, review it, decide it, and build a program. The other guides on this page work the same way in a test meeting.",
      },
    ],
  },
  {
    id: "set-up",
    title: "Set Up the Meeting",
    when: "Months ahead, before anything opens.",
    steps: [
      {
        title: "Follow the Checklist",
        text: "A new meeting's Overview lists what it still needs, each with a link: dates, fees, abstract categories, reviewers, judges, the judging rubric, and the planning checklist. Work down it.",
        page: "overview",
      },
      {
        title: "Set the Dates and Place",
        get text() {
          return `On Settings, enter the venue, the start and end, and when registration and abstract submission open and close. Every time is ${MEETING_ZONE_NAME}.`;
        },
        page: "settings",
      },
      {
        title: "Add the Fees",
        text: "Add each registration type and add-on with its price. A fee can have an early price that ends on a date, and a limit on places. You can copy another meeting's fees.",
        page: "fees",
      },
      {
        title: "Add the Abstract Categories",
        text: "Authors must choose one category to submit. Add, rename, and reorder them.",
        page: "categories",
      },
      {
        title: "Add Your People",
        text: "Add reviewers, judges, and other chairs by email. Each is emailed, and must have signed in to the site once before you can add them.",
        page: "roles",
      },
      {
        title: "Load the Plan",
        text: "Planning gives you a checklist with due dates worked out from the meeting's dates, a budget, and the rooms and meals. You can start from another meeting's plan.",
        page: "planning",
      },
    ],
  },
  {
    id: "registration",
    title: "Open and Run Registration",
    when: "From the day registration opens until the meeting.",
    steps: [
      {
        title: "Open Registration",
        text: `On the Overview, change the stage to ${STAGE.registration_open}. The meeting is now public and people can register. A ${STAGE.draft} meeting is hidden.`,
        page: "overview",
      },
      {
        title: "See Who Has Paid",
        text: "Registrations lists everyone with what they owe. Filter to Balance Due, search by name, and download a spreadsheet. The counts at the top are what to tell the venue and the caterer, with dietary and access needs.",
        page: "registrations",
      },
      {
        title: "Record a Check",
        text: "Open the person's registration and record the check or other payment with its number. PayPal payments are recorded on their own.",
        page: "registrations",
      },
      {
        title: "Fix a Registration",
        text: "Open it to change its type, adjust its total, cancel it, or hand it to another person. Every change is kept in its history. Refunds are sent in PayPal by the treasurer, then recorded here.",
        page: "registrations",
      },
      {
        title: "Write to Everyone",
        text: "Email Everyone Registered sends parking, the schedule, or a reminder to all of them, or only to those who still owe.",
        page: "emails",
      },
    ],
  },
  {
    id: "abstracts",
    title: "Abstracts, Review, and Decisions",
    when: "From the day submission opens until authors have their answers.",
    steps: [
      {
        title: "Open Submission",
        text: `Change the stage to ${STAGE.submission_open}. Authors can submit until the deadline you set. You can add an abstract for someone yourself, also after the deadline.`,
        page: "overview",
      },
      {
        title: "Remind Authors With Drafts",
        text: "Before the deadline, open Remind Authors on Abstracts to email those who have not submitted.",
        page: "reviewers",
      },
      {
        title: "Assign Reviewers",
        text: `When submission closes, change the stage to ${STAGE.review}. On Abstracts, use Assign Automatically to spread the work evenly around every conflict of interest, or assign by hand.`,
        page: "reviewers",
        show: [
          {
            target: ACTIONS,
            title: "Assign Automatically",
            text: "Spreads the abstracts evenly over the reviewers, around every conflict of interest.",
          },
          {
            target: LIST_FIND,
            title: "Find the Ones Left",
            text: "Filter to No Reviewer to see what is still unassigned.",
          },
          {
            target: LIST_ROW,
            title: "One at a Time",
            text: "Assign opens one abstract and its reviewers.",
          },
          {
            target: LIST_TICK,
            title: "Several at Once",
            text: "Tick abstracts and a bar appears. Choose a reviewer there and press Assign.",
          },
        ],
      },
      {
        title: "Watch the Reviews Come In",
        text: "Abstracts shows reviews in against assigned, and who is behind. Send a reminder to reviewers who have not finished.",
        page: "reviewers",
      },
      {
        title: "Decide",
        text: `Change the stage to ${STAGE.decisions}. On Decisions, read the reviews and accept each abstract as oral or poster, reject it, or ask for a revision. Tick several to accept them at once.`,
        page: "decisions",
        show: [
          {
            target: LIST_FIND,
            title: "Find the Ones Left",
            text: "Filter to No Decision.",
          },
          {
            target: LIST_ROW,
            title: "One at a Time",
            text: "Decide opens the abstract's reviews, then accept it as oral or poster, reject it, or ask for a revision.",
          },
          {
            target: LIST_TICK,
            title: "Several at Once",
            text: "Tick abstracts and a bar appears. Choose oral or poster there and press Accept.",
          },
          {
            target: '[data-tour="release"]',
            title: "Release",
            text: "Authors are told nothing until you press this. It shows once a decision is waiting.",
          },
        ],
      },
      {
        title: "Release the Decisions",
        text: "Nothing reaches an author until you release. Releasing emails every author their decision. Your own abstracts are left for another chair or an admin.",
        page: "decisions",
      },
    ],
  },
  {
    id: "program",
    title: "Build the Program",
    when: "After decisions, a few weeks before the meeting.",
    steps: [
      {
        title: "Add Days and Sessions",
        text: "On Program, add each day, then its sessions with a time and a room. Sessions can run at the same time.",
        page: "program",
        show: [
          {
            target: '[data-tour="add-day"]',
            title: "Add a Day",
            text: "Choose a date. The day opens, ready for its sessions.",
          },
          {
            target: ACTIONS,
            title: "Add Session",
            text: "Give the session a name, a time, and a room. Then place accepted abstracts in it.",
          },
          {
            target: '[data-tour="unplaced"]',
            title: "Not Placed Yet",
            text: "How many accepted abstracts still need a session.",
          },
        ],
      },
      {
        title: "Place the Abstracts",
        text: "Put each accepted abstract in a session. The page counts the ones not placed yet. Add invited speakers and sponsors on their own pages.",
        page: "program",
      },
      {
        title: "Publish",
        text: `Change the stage to ${STAGE.scheduled} and the program is public. Abstracts go public on the Abstracts Public date in Settings. Generate the program PDF and the abstract book when the schedule is final.`,
        page: "book",
      },
      {
        title: "Tell the Presenters",
        text: "Presenters shows who presents each abstract and who has not registered. Email the ones who have not, then email every presenter their day, time, and room.",
        page: "presenters",
      },
      {
        title: "Assign the Judges",
        text: "On Judging, set the rubric, then assign judges to the student presentations automatically. A judge is never given their own student or their own school.",
        page: "judging",
      },
    ],
  },
  {
    id: "meeting-day",
    title: "The Day of the Meeting",
    when: "The week of the meeting and the day itself.",
    steps: [
      {
        title: "Print the Badges",
        text: "Badges prints on Avery 5390 or 5392 inserts. Print the test sheet first and adjust for your printer.",
        page: "badges",
      },
      {
        title: "Run the Check-In Desk",
        text: "Scan a ticket with a phone's camera, type its code, or find the person by name. The desk says if they already checked in or still owe.",
        page: "check-in",
        show: [
          {
            target: ".desk-find",
            title: "Find a Person",
            text: "Type a name, an email, or a badge name.",
          },
          {
            target: '[data-tour="scan"]',
            title: "Scan a Ticket",
            text: "Use the phone's camera on the ticket's code, or type the code.",
          },
          {
            target: ACTIONS,
            title: "Add a Walk-In",
            text: "Registers someone at the desk, with their check or cash.",
          },
        ],
      },
      {
        title: "Add a Walk-In",
        text: "Register someone at the desk, record their check or cash, and check them in, also after registration has closed.",
        page: "check-in",
      },
      {
        title: "Watch the Judging",
        text: "Judges score on their phones. Judging shows each presentation against each judge, filled once scored, and can remind judges who have not finished.",
        page: "judging",
      },
      {
        title: "Close Judging and Read the Results",
        text: "Close judging so scores cannot change. Results ranks each group by the average of the judges' totals. Record each winner from there.",
        page: "judging",
      },
    ],
  },
  {
    id: "after",
    title: "After the Meeting",
    when: "The weeks after.",
    steps: [
      {
        title: "Release the Certificates",
        text: "Set the wording and the two signers, then tick the release box. People download their own from their account: attendance for those checked in, presentation for presenters, and award for winners.",
        page: "certificates",
      },
      {
        title: "Settle the Money",
        text: "Payments lists every payment, what PayPal kept, and what was refunded, with totals and a spreadsheet for the treasurer.",
        page: "payments",
      },
      {
        title: "Record Who Served",
        text: "Record the organizers, hosts, chairs, reviewers, and judges, so the branch's history has them. Speakers and moderators come from Speakers and Program.",
        page: "served",
      },
      {
        title: "Finish the Meeting",
        text: `Change the stage to ${STAGE.complete}. Registration closes and the abstracts are public for good. Dietary needs, access needs, and emergency contacts are cleared from the site after the meeting.`,
        page: "overview",
      },
    ],
  },
];

/** A guide's Show Me How, page by page in the guide's order, from the page `from` on. */
export function guideTour(steps: GuideStep[], from: string): TourPage[] {
  const pages: TourPage[] = [];
  for (const step of steps) {
    if (!step.page || !step.show) continue;
    const last = pages.at(-1);
    if (last?.page === step.page) last.steps.push(...step.show);
    else pages.push({ page: step.page, steps: [...step.show] });
  }
  const start = pages.findIndex((part) => part.page === from);
  return start < 0 ? [] : pages.slice(start);
}
