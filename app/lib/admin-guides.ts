import { EDITION_STATUS_LABELS as STAGE } from "./vocab";

// How to set up and run a meeting, for the Guides page in the admin area (routes/admin.guides.tsx): one guide per part
// of a meeting, in the order it happens. KEEP THIS CURRENT with lib/admin-features: when a page, a button or a rule a
// step names changes, change the step in the same pull request. A step says what to do and where, in one to three
// sentences; `page` is the meeting's page it is done on, by its id in the menu (lib/admin-nav-meeting.ts).
type GuideStep = { title: string; text: string; page?: string };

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
        text: "On Settings, enter the venue, the start and end, and when registration and abstract submission open and close. Every time is Central time.",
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
        title: "Assign Reviewers",
        text: `When submission closes, change the stage to ${STAGE.review}. On Abstracts, use Assign Automatically to spread the work evenly around every conflict of interest, or assign by hand.`,
        page: "reviewers",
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
        text: "Record the organizers, hosts, chairs, reviewers, judges, moderators, and speakers, so the branch's history has them.",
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
