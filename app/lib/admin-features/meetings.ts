import { MEETING_ZONE_NAME } from "../format";
import { EDITION_STATUSES, EDITION_STATUS_LABELS, type EditionStatus } from "../vocab";
import { AREA_NAMES, HOME, SETTINGS, type FeatureSection } from "./types";

const stage = (name: EditionStatus) => EDITION_STATUS_LABELS[name];
const stages = EDITION_STATUSES.map(stage).join(", ");

export const MEETING_SECTIONS: FeatureSection[] = [
  {
    id: "meetings",
    title: "Meetings",
    intro: `How a meeting is set up and what each stage opens to the public; officers need the ${AREA_NAMES.meetings} area.`,
    items: [
      {
        name: "New Meeting",
        text: "Choose spring or fall and a year. The name fills in, for example 2027 Spring Meeting, unless you type another.",
        tag: "Officers",
        to: "/admin/editions/new",
        label: "New Meeting",
      },
      {
        name: "Eight Stages",
        text: `A meeting is at one stage: ${stages}. You change the stage on the meeting's Overview.`,
        tag: "Officers",
        page: "overview",
      },
      {
        name: "Still Not Public",
        text: `The chair's page, Program, and Decisions say what the public cannot see yet, and what to change to show it: the ${stage("scheduled")} stage or the Abstracts Public date.`,
        tag: "Officers",
        page: "overview",
      },
      {
        name: "Guides",
        text: "Step by step guides to setting up and running a meeting, in the order it happens, each step linked to its page. Help, the question mark at the top of every page, lists them.",
        tag: "Chairs",
      },
      {
        name: "Needs Attention",
        text: "Home counts what waits for you, such as balances due, refunds due, reviews overdue, decisions waiting, messages, and names to review. Each count opens the page that clears it.",
        tag: "Officers",
        ...HOME,
      },
      {
        name: "Meeting Overview",
        text: "A meeting's page shows its stage, its dates with the next one marked, and the figures for registration and abstracts. Each figure opens its page. A chair or an officer sees the figures they may act on.",
        tag: "Officers",
        page: "overview",
      },
      {
        name: "Planning Checklist",
        text: "Each meeting has a Planning page. Load a checklist with due dates worked out from the meeting's dates, give each task an owner, and tick off its steps. Tasks link to the page where the work is done, and the documents you keep elsewhere are linked at the top.",
        tag: "Officers",
        page: "planning",
      },
      {
        name: "Meeting Budget",
        text: "Price the budget for a number of people, with a quantity and unit price on each line. Planning works out the tax, cost per person, difference, and margin. Registration income and PayPal fees come from the site's own records.",
        tag: "Officers",
        page: "planning",
      },
      {
        name: "Venue and Food",
        text: "Planning keeps rooms by day and time, venue notes, contacts, and meals, with the number registered beside them. The meeting's chair also sees dietary needs there.",
        tag: "Officers",
        page: "planning",
      },
      {
        name: "Copy a Plan",
        text: "Start a meeting's plan from another meeting's. Due dates move to fit the new dates.",
        tag: "Officers",
        page: "planning",
      },
      {
        name: "Sign-Up Charts",
        text: "The overview draws registrations and abstracts added up day by day, with the closing date marked, so a chair sees whether the meeting is on pace.",
        tag: "Officers",
        page: "overview",
      },
      {
        name: "Abstracts Chart",
        text: "The Meetings page draws accepted abstracts at each past meeting, talks and posters stacked. Settings can switch it off.",
        tag: "Everyone",
        ...SETTINGS,
      },
      {
        name: "Draft Meetings",
        text: `A ${stage("draft")} meeting is not shown to the public and cannot be registered for.`,
        tag: "Officers",
        page: "overview",
      },
      {
        name: "Registration Dates",
        text: `Registration is open from ${stage("registration_open")} until ${stage("complete")}. Opening and closing dates you set narrow that.`,
        tag: "Officers",
        page: "settings",
      },
      {
        name: "Test Meetings",
        text: "A rehearsal meeting where every feature works and nothing counts toward a real record. It is hidden from the menu, search, and Google, and opens only by a private link you send. New Test Meeting makes one with example fees, topics, and rubric copied from the latest real meeting.",
        tag: "Admins",
        ...HOME,
      },
      {
        name: "Practice for Chairs",
        text: "A test meeting's chairs run all of it, as a real meeting's chairs do. They copy its private link from Settings to invite testers. They cannot delete it or change its link.",
        tag: "Chairs",
        page: "settings",
      },
      {
        name: "Test Meeting Link",
        text: "On a test meeting's settings page, copy its private link or make a new one, which stops the old link and every browser that used it. A test meeting that took no real payment can be deleted whole; a real meeting never can, and a test meeting never becomes real.",
        tag: "Admins",
        page: "settings",
      },
      {
        name: "Test Payments",
        text: "In a test meeting the Pay button says Test Payment and moves no money, yet records the payment as a real one would. The Payments page can simulate a refund, a dispute, and a reversal. A fee marked Charge for Real Through PayPal takes real money.",
        tag: "Admins",
        page: "payments",
      },
      {
        name: "Submission Dates",
        text: `New abstracts are taken only in ${stage("submission_open")}, between any dates you set.`,
        tag: "Officers",
        page: "settings",
      },
      {
        name: "Late Revisions",
        text: `An abstract sent back for changes can be revised until the meeting is ${stage("scheduled")}, even after the deadline.`,
        tag: "Officers",
        page: "settings",
      },
      {
        name: "Public Program",
        text: `The program is public from ${stage("scheduled")}. Each placed abstract's page and its authors' My Abstracts then show its day, time, and room, with Add to Calendar.`,
        tag: "Officers",
        page: "settings",
      },
      {
        name: "Public Abstracts",
        text: `Abstracts go public on the Abstracts public date once ${stage("scheduled")}. They are always public once ${stage("complete")} or ${stage("archived")}.`,
        tag: "Officers",
        page: "settings",
      },
      {
        name: "Venue and Dates",
        get text() {
          return `Set the venue, address, city, start, and end. Every date and time is ${MEETING_ZONE_NAME}.`;
        },
        tag: "Officers",
        page: "settings",
      },
      {
        name: "Payment Instructions",
        text: "Say where to mail a check. People who still owe see it on the registration page.",
        tag: "Officers",
        page: "settings",
      },
      {
        name: "Word Limit",
        text: "A meeting can set its own abstract word limit. Without one, the site's default applies.",
        tag: "Officers",
        page: "settings",
      },
      {
        name: "Abstract Categories",
        text: "Authors must choose one to submit. Add, rename, reorder, and remove them on the meeting's Abstract Categories page.",
        tag: "Officers",
        page: "categories",
      },
      {
        name: "Hide Author Names",
        text: "A meeting can hide author names from its reviewers.",
        tag: "Officers",
        page: "settings",
      },
      {
        name: "Abstracts List Note",
        text: "Add a note above a meeting's public list of abstracts.",
        tag: "Officers",
        page: "settings",
      },
    ],
  },
  {
    id: "program",
    title: "Program and Abstract Book",
    intro: "The program, the abstract book, and the speaker and sponsor lists for each meeting.",
    items: [
      {
        name: "Build the Program",
        text: "Add days and sessions, including sessions at the same time. Place accepted abstracts, speakers, or your own items in them.",
        tag: "Chairs",
        page: "program",
      },
      {
        name: "Unplaced Abstracts",
        text: "The Program page says how many accepted abstracts are not placed yet.",
        tag: "Chairs",
        page: "program",
      },
      {
        name: "Program PDF",
        text: "Generate the program as a PDF. It is public once you publish it.",
        tag: "Chairs",
        page: "program",
      },
      {
        name: "Draft Abstract Book",
        text: "Generate a draft from the accepted abstracts, then arrange its sections and entries and preview it.",
        tag: "Chairs",
        page: "book",
      },
      {
        name: "Publish the Book",
        text: "Publishing freezes the abstract codes and makes the PDF. The book is in the public archive only once its PDF exists.",
        tag: "Chairs",
        page: "book",
      },
      {
        name: "Invited Speakers",
        text: "Add an affiliation, a role, a talk title, and a bio. Speakers appear on the public program.",
        tag: "Chairs",
        page: "speakers",
      },
      {
        name: "Sponsors",
        text: "Add a tier and a website. Sponsors appear on the public program.",
        tag: "Chairs",
        page: "sponsors",
      },
      {
        name: "Who Served",
        text: "Record the organizers, local hosts, program chairs, reviewers, and judges. Speakers and moderators come from Speakers and Program.",
        tag: "Chairs",
        page: "served",
      },
    ],
  },
];
