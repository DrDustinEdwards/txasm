import { PAGES } from "./page-names";
import {
  CONTACT_MESSAGE_MONTHS,
  DEFAULT_DELETED_RECORD_YEARS,
  SENSITIVE_DAYS_AFTER_MEETING,
} from "./retention-periods";
import {
  DEFAULT_ACTIVE_MONTHS,
  DEFAULT_WORD_LIMIT,
  EDITION_STATUSES,
  EDITION_STATUS_LABELS,
  JUDGING_SCORES,
  JUDGING_SCORE_LABELS,
  SENT_EMAIL_KINDS,
  SENT_EMAIL_KIND_LABELS,
} from "./vocab";

// What the site does, for the Features page in the admin area (routes/admin.features.tsx). KEEP THIS CURRENT: when a
// feature ships, changes or goes away, change its line here in the same pull request. Say only what the site does today,
// in words an officer who is not a developer would use; never describe work that is not live.
//
// Each section is one area of the site. `who` on a section says who may do what is listed under it; `who` on an item
// replaces it for that item. `to` and `label` give the page where it is done, the label being the name that page gives
// itself. A page that belongs to one meeting cannot be linked without a meeting, so its item links All Meetings and its
// text says which page of the meeting to open.

type FeatureItem = {
  text: string;
  who?: string;
} & ({ to: string; label: string } | { to?: undefined; label?: undefined });

export type FeatureSection = {
  id: string;
  title: string;
  who?: string;
  items: FeatureItem[];
};

// The names of the parts of the admin area an admin can open to an officer (Branch Officers page). tests/admin-features
// checks these against OFFICER_AREA_NAMES in the data access.
export const AREA_NAMES = {
  meetings: "Meetings",
  registrations: "Registrations and Payments",
  people: "Members and People",
  awards: "Awards",
  content: "Site Content",
  messages: "Messages",
} as const;

const officersWith = (area: keyof typeof AREA_NAMES) =>
  `Officers with the ${AREA_NAMES[area]} area, and admins`;
const CHAIRS = "Chairs of the meeting, and admins";
const ADMINS = "Admins";
const EVERYONE = "Anyone with an account";
const stages = EDITION_STATUSES.map((stage) => EDITION_STATUS_LABELS[stage]).join(", ");
const stage = (name: (typeof EDITION_STATUSES)[number]) => EDITION_STATUS_LABELS[name];
const scoreRange = `${JUDGING_SCORES[0]} (${JUDGING_SCORE_LABELS[0].toLowerCase()}) to ${
  JUDGING_SCORES[JUDGING_SCORES.length - 1]
} (${JUDGING_SCORE_LABELS[JUDGING_SCORE_LABELS.length - 1].toLowerCase()})`;
const mailKinds = SENT_EMAIL_KINDS.map((kind) => SENT_EMAIL_KIND_LABELS[kind].toLowerCase()).join(
  ", ",
);

const MEETINGS = { to: "/admin", label: "All Meetings" } as const;

export const FEATURE_SECTIONS: FeatureSection[] = [
  {
    id: "meetings",
    title: "Meetings",
    who: officersWith("meetings"),
    items: [
      {
        text: "Create a meeting by choosing spring or fall and a year. Its name is filled in for you, for example 2027 Spring Meeting, unless you type another. It starts as a Draft unless you pick another stage.",
        to: "/admin/editions/new",
        label: "New Meeting",
      },
      {
        text: `Every meeting is at one stage: ${stages}. The stage decides what the public can do. A ${stage("draft")} meeting is not shown to the public and cannot be registered for. You change the stage on the meeting's own page.`,
        ...MEETINGS,
      },
      {
        text: `Registration is open from the ${stage("registration_open")} stage until the meeting is ${stage("complete")}. When you set a registration opening or closing date, registration is open only between them.`,
        ...MEETINGS,
      },
      {
        text: `New abstracts are taken only in the ${stage("submission_open")} stage, and when you set an opening date or a deadline, only between them. An abstract sent back for changes can still be revised until the meeting is ${stage("scheduled")}, even after the deadline.`,
        ...MEETINGS,
      },
      {
        text: `The program is public from the ${stage("scheduled")} stage. The abstracts become public on the Abstracts public date you set once the meeting is ${stage("scheduled")}, and always once it is ${stage("complete")} or ${stage("archived")}.`,
        ...MEETINGS,
      },
      {
        text: "Each meeting has a venue, an address, a city, a start and an end (every date and time you set is in Central time), and payment instructions, for example where to mail a check. People who still owe see the instructions on the registration page.",
        ...MEETINGS,
      },
      {
        text: `Each meeting can have its own word limit for abstracts. Without one, the default is used (${DEFAULT_WORD_LIMIT} words until an admin changes it in Settings).`,
        ...MEETINGS,
      },
      {
        text: "Each meeting has its own list of abstract categories. Authors must choose one to submit. You add, rename, reorder and remove them on the meeting's Abstract Categories page.",
        ...MEETINGS,
      },
      {
        text: "On the meeting's own page you can hide author names from its reviewers, and add a note shown above its public abstracts list.",
        ...MEETINGS,
      },
    ],
  },
  {
    id: "program",
    title: "Program and Abstract Book",
    who: CHAIRS,
    items: [
      {
        text: "Build the program day by day on the meeting's Program page. Add sessions, including sessions held at the same time, then place accepted abstracts, invited speakers or items of your own in them. The page says how many accepted abstracts are not placed yet.",
        ...MEETINGS,
      },
      {
        text: "Generate the program as a PDF, then publish it. It is public once you publish it.",
        ...MEETINGS,
      },
      {
        text: "Generate a draft abstract book from the accepted abstracts on the meeting's Book page. Arrange its sections and entries, leave entries out, and preview it. Publishing freezes the abstract codes and makes the PDF. The book is in the public archive only once its PDF exists.",
        ...MEETINGS,
      },
      {
        text: "List invited speakers on the meeting's Speakers page, each with an affiliation, a role (keynote, Goldschmidt lecture, award lecture, career or other), a talk title and a bio. They appear on the meeting's public program.",
        ...MEETINGS,
      },
      {
        text: "List sponsors on the meeting's Sponsors page, each with a tier and a website. They appear on the meeting's public program.",
        ...MEETINGS,
      },
      {
        text: "Record who served at a meeting on its Who Served page: organizers, local hosts, program chairs, reviewers, judges, moderators and speakers.",
        ...MEETINGS,
      },
    ],
  },
  {
    id: "abstracts",
    title: "Abstracts, Review and Decisions",
    who: CHAIRS,
    items: [
      {
        text: "Authors write an abstract with a title, a body, a topic, a level, authors and their affiliations, and say whether they prefer an oral or a poster presentation. They can save a draft, submit it, and withdraw it.",
        who: "Authors",
        to: "/my/abstracts",
        label: "My Abstracts",
      },
      {
        text: "An abstract cannot be submitted without a title, a body within the word limit, a topic, a level and at least one author. A submitted abstract can still be changed until submission closes.",
        who: "Authors",
      },
      {
        text: "Undergraduate and graduate students can enter their presentation in the student award competition when they submit.",
        who: "Authors",
      },
      {
        text: "The site emails an author when they submit or withdraw an abstract.",
        who: "Authors",
      },
      {
        text: "An admin adds each reviewer, judge or chair to a meeting by email on the meeting's Roles page, and the person is emailed. They must have signed in to the site once before they can be added.",
        who: ADMINS,
        ...MEETINGS,
      },
      {
        text: "Give an abstract to a reviewer, or tick several abstracts and give them all to one reviewer, on the meeting's Reviewers page. A reviewer who is an author of the abstract, or who has declared a conflict, cannot be given it.",
        ...MEETINGS,
      },
      {
        text: "Reviewers recommend accept, revise or reject, with a comment shared with the chairs and the other reviewers and a confidential comment for chairs only. A reviewer can declare a conflict of interest, which removes the assignment. Reviews cannot be changed after the Reviews due date.",
        who: "Reviewers",
        to: "/review",
        label: "My Reviews",
      },
      {
        text: "You can read every review of an abstract, including the confidential comments, and email a reminder to the reviewers who have unfinished reviews. Nobody is emailed twice within 12 hours.",
        ...MEETINGS,
      },
      {
        text: "Record a decision on the meeting's Decisions page: accept as an oral or a poster presentation, reject, or ask for revision, with a message to the author. You can accept several ticked abstracts at once.",
        ...MEETINGS,
      },
      {
        text: "Decisions stay private until you release them. Releasing emails each author their decision. A chair's own abstracts are left for another chair or an admin to release.",
        ...MEETINGS,
      },
      {
        text: "On the meeting's Presenters page you see who presents each accepted abstract and which presenters have registered, and you can email the ones who have not.",
        ...MEETINGS,
      },
      {
        text: "Download a spreadsheet of a meeting's abstracts, with status, level, topic, requested and decided format, authors, affiliations and decision, from its Reviewers or Decisions page.",
        ...MEETINGS,
      },
      {
        text: "When a meeting's abstracts are public, anyone can search them by author, title or topic.",
        who: "Everyone",
        to: PAGES.abstracts.path,
        label: PAGES.abstracts.name,
      },
    ],
  },
  {
    id: "registration",
    title: "Registration and Payments",
    who: `${officersWith("registrations")}; chairs of the meeting for the lists`,
    items: [
      {
        text: "People register on the meeting's registration page after signing in. They choose a registration type and any add-ons, and one account can register several people and pay once.",
        who: EVERYONE,
        to: "/meetings",
        label: PAGES.meetings.name,
      },
      {
        text: "Set a meeting's fees on its Fees page: registration types and add-ons, each with a price, a note, an early price that ends on a date, and a limit on places. A fee marked not offered is left off the form. A fee that is full cannot be chosen.",
        who: officersWith("registrations"),
        ...MEETINGS,
      },
      {
        text: "A registration that costs nothing is marked No charge as soon as it is made.",
        who: EVERYONE,
      },
      {
        text: "People pay for all their unpaid registrations for a meeting at once, online with PayPal. When the payment goes through, each registration it covers is marked paid and the payer is emailed.",
        who: EVERYONE,
        to: "/my/registrations",
        label: "My Registrations",
      },
      {
        text: "On the meeting's Registrations page you can record a check or another payment by hand, with the check or invoice number, or mark a registration No charge.",
        ...MEETINGS,
      },
      {
        text: "The Registrations page shows who has paid and who owes, the total received and the total owed. You can show everyone, those not paid, those not checked in, or those canceled, and search by name, email or institution. You can download it as a spreadsheet.",
        ...MEETINGS,
      },
      {
        text: "You can cancel a registration, and bring a canceled one back. A person can cancel their own registration while registration is open and it is not paid; a paid one is canceled by an organizer. A paid registration that is canceled is flagged as a refund due.",
        ...MEETINGS,
      },
      {
        text: "An invoice for what is owed, or a receipt once it is paid, can be downloaded as a PDF by the person who registered.",
        who: EVERYONE,
        to: "/my/registrations",
        label: "My Registrations",
      },
      {
        text: "Refunds are made in PayPal by the treasurer, not on this site. A registration paid online shows Refunded here once PayPal reports the whole payment refunded.",
        who: "The treasurer",
      },
      {
        text: "On the meeting's Registrations page you can record a refund of any amount against a registration once it has been sent, including a paid registration that was canceled. When PayPal reports a refund of only part of a payment, each registration it covered shows Refund received, not assigned until you record whose it was.",
        ...MEETINGS,
      },
      {
        text: "A person can change their registration while registration is open: a different registration type, or different add-ons. They see the new price and what changes before they confirm. If they had paid and it costs more, they pay only the difference. If it costs less, the amount owed back is flagged for the organizers, unless it is after the refund date, and the page says so before they confirm. They are emailed the new total.",
        who: EVERYONE,
        to: "/my/registrations",
        label: "My Registrations",
      },
      {
        text: "On the meeting's Registrations page you can change any registration the same way until the meeting is complete, with the same prices and the same rules about money.",
        ...MEETINGS,
      },
      {
        text: "A registration can be handed to another person, by the person who made it while registration is open or by an organizer. The name and email change, the badge name, diet, access needs and emergency contact are cleared, and no money moves.",
        who: EVERYONE,
        to: "/my/registrations",
        label: "My Registrations",
      },
      {
        text: "A person registered by someone else (a student registered by a professor) sees that registration with their own check-in code, marked as registered for them by that person, once their email is confirmed on the site. They can add their own details, such as dietary needs, but they cannot pay for it, change it or cancel it.",
        who: EVERYONE,
        to: "/my/registrations",
        label: "My Registrations",
      },
      {
        text: "An admin can turn on a rule in Settings that no registration fee is refunded after a meeting's early registration deadline. The registration form, the invoice and the registration email then state the date.",
        who: ADMINS,
        to: "/admin/settings",
        label: "Settings",
      },
    ],
  },
  {
    id: "check-in",
    title: "Check-In and Certificates",
    who: `${officersWith("registrations")}; chairs of the meeting`,
    items: [
      {
        text: "Each registration gets a check-in QR code, shown on the registration page of the person who registered.",
        who: EVERYONE,
        to: "/meetings",
        label: PAGES.meetings.name,
      },
      {
        text: "At the meeting's Check-In page, scan a ticket's QR code with the camera or type its code, or find a person by name and check them in by hand. The desk tells you when someone is already checked in or still owes a fee. A check-in can be undone.",
        ...MEETINGS,
      },
      {
        text: "Download the meeting's name badges as one PDF, eight to a sheet, from its Registrations page.",
        ...MEETINGS,
      },
      {
        text: "On the meeting's Certificates page, set the wording and two signers for certificates of presentation, award certificates and certificates of attendance, or copy them from another meeting. You can download all of one kind as a single PDF, or one person's.",
        who: CHAIRS,
        ...MEETINGS,
      },
      {
        text: "Certificates of attendance are for people who were checked in. Presentation certificates are for presenters of accepted abstracts. Award certificates are for the award recipients recorded for the meeting.",
        who: CHAIRS,
      },
      {
        text: "Ticking the release box on the Certificates page lets presenters, award recipients and attendees download their own certificate from their account.",
        who: CHAIRS,
        to: "/my/record",
        label: "My Record",
      },
    ],
  },
  {
    id: "judging",
    title: "Judging and Awards",
    who: CHAIRS,
    items: [
      {
        text: "On the meeting's Judging page, choose how many judges each student presentation gets and assign them automatically. A judge is not given a presentation they are an author of, whose presenter they mentor, or that is from their own institution, and a judge can declare a conflict.",
        ...MEETINGS,
      },
      {
        text: "You can also remove a judge from a presentation, and email the judges who have unfinished scoring. Nobody is emailed twice within 12 hours.",
        ...MEETINGS,
      },
      {
        text: `Each meeting has its own judging rubric, a list of items in a Content group and a Presentation group, each scored ${scoreRange}.`,
        ...MEETINGS,
      },
      {
        text: "Judges see the presentations assigned to them and score each one.",
        who: "Judges",
        to: "/judging",
        label: "My Judging",
      },
      {
        text: "Close judging so scores can no longer change, and open it again if you need to.",
        ...MEETINGS,
      },
      {
        text: "The Judging Results page ranks each group, for example Undergraduate oral or Graduate poster, by the average of the judges' totals, and shows each judge's total. You can download it as a spreadsheet.",
        ...MEETINGS,
      },
      {
        text: "From the results you can record a winner as a recipient of one of the awards, with a placement.",
        ...MEETINGS,
      },
      {
        text: "Add and edit awards: a name, a description, the namesake's bio, a place in the list, and whether it is a student award. Under each award, list its recipients by year with their institution, mentor, category, placement and meeting.",
        who: officersWith("awards"),
        to: "/admin/awards",
        label: "Awards",
      },
      {
        text: "Visitors read about each award and search past recipients by name, institution, mentor, award or year.",
        who: "Everyone",
        to: PAGES.awardees.path,
        label: PAGES.awardees.name,
      },
    ],
  },
  {
    id: "people",
    title: "Members and People",
    who: officersWith("people"),
    items: [
      {
        text: "Someone is a member from the day they register until one year after the meeting ends, when their registration is paid or marked No charge. A canceled or unpaid registration does not make a member. The page lists current and lapsed members, can be downloaded as a spreadsheet, and has a button that rebuilds memberships from the registrations.",
        to: "/admin/members",
        label: "Members",
      },
      {
        text: "The People page keeps one record for each person and can be searched by name or institution. Open a record to change the name, institution and ORCID, add other spellings of the name, see their email addresses and the meetings they took part in, and merge it into another record when two are the same person.",
        to: "/admin/people",
        label: "People",
      },
      {
        text: "Buttons on the People page match the names of officers, award recipients, mentors and authors to people records. Names the site is not sure of are listed to review.",
        to: "/admin/people/review",
        label: "Names to Review",
      },
      {
        text: "School Names lists the other ways a school is written, for example UTSA, so they are treated as the same school.",
        to: "/admin/people/schools",
        label: "School Names",
      },
      {
        text: `A person counts as active when their last meeting is within a set number of months (${DEFAULT_ACTIVE_MONTHS} until an admin changes it in Settings).`,
        who: ADMINS,
        to: "/admin/settings",
        label: "Settings",
      },
    ],
  },
  {
    id: "access",
    title: "Officers and Access",
    items: [
      {
        text: "An admin chooses which parts of the admin area each current officer can open: Meetings, Registrations and Payments, Members and People, Awards, Site Content and Messages. The officer must have signed in to the site once, with the email address you enter.",
        who: ADMINS,
        to: "/admin/officers",
        label: "Branch Officers",
      },
      {
        text: "An officer's access ends when their line moves to the past officers, is given to someone else, or is removed.",
        who: ADMINS,
        to: "/admin/officers",
        label: "Branch Officers",
      },
      {
        text: "Chairs, reviewers and judges get their access from the meeting they serve, not from the Branch Officers page. A chair opens the Chair Portal, which lists the meetings they chair and the pages they may use.",
        who: "Chairs",
        to: "/chair",
        label: "Chair Portal",
      },
      {
        text: "Admins are set by the site's owner, not in the admin area. An admin can open every page and chairs every meeting.",
        who: ADMINS,
      },
      {
        text: "People sign in with a passkey, or with a link emailed to them. There are no passwords. From their account they can change their name and email address, add addresses, add or remove passkeys, and see the devices they are signed in on.",
        who: EVERYONE,
        to: "/account",
        label: "Account",
      },
    ],
  },
  {
    id: "content",
    title: "Site Content",
    who: officersWith("content"),
    items: [
      {
        text: "Keep the lists of current officers, the advisory board and past officers, with each person's role, affiliation, location, term and place in the list.",
        to: "/admin/officers",
        label: "Branch Officers",
      },
      {
        text: "Upload newsletters, abstract books and programs as PDFs (up to 50 MB) and brand images (up to 5 MB). A document is public only while it is published; you can publish it when you upload it or later.",
        to: "/admin/documents",
        label: "Documents",
      },
      {
        text: "Keep the Trail up to date: each meeting by year and season with its host city, the national meetings held in Texas, and the cities with their place on the map.",
        to: "/admin/trail",
        label: "Trail",
      },
      {
        text: "An admin sets the site's names, contact email, footer links, default abstract word limit, how many months a member stays active, the refund rule, and how many years a deleted account's registrations keep the name and email.",
        who: ADMINS,
        to: "/admin/settings",
        label: "Settings",
      },
    ],
  },
  {
    id: "messages",
    title: "Messages and Email",
    items: [
      {
        text: "Messages sent from the Contact page are kept here and also emailed to the contact address set in Settings. Reply by email from the page, and mark a message handled.",
        who: officersWith("messages"),
        to: "/admin/messages",
        label: "Messages",
      },
      {
        text: "An admin can make addresses at the site's domain that forward to chosen inboxes, or to every current officer on the Branch Officers page. An inbox receives mail only after its owner has confirmed it.",
        who: ADMINS,
        to: "/admin/mail",
        label: "Email Forwards",
      },
      {
        text: "The site emails people by itself when they register, when a registration is paid or canceled, when a payment is received, when they submit or withdraw an abstract, when a decision is released, and when they are made a chair, reviewer or judge.",
      },
      {
        text: `On the meeting's Sent Email page you can search every email the site sent for the meeting and filter by kind (${mailKinds}). Each shows whether it was sent.`,
        who: CHAIRS,
        ...MEETINGS,
      },
    ],
  },
  {
    id: "records",
    title: "Records, Backups and Privacy",
    items: [
      {
        text: "The database is backed up every night, and uploaded files are copied every night too.",
      },
      {
        text: `Dietary needs, access needs and emergency contacts are removed from a registration ${SENSITIVE_DAYS_AFTER_MEETING} days after the meeting.`,
      },
      {
        text: `Contact messages and the record of emails sent are deleted after ${CONTACT_MESSAGE_MONTHS} months.`,
      },
      {
        text: `A person can delete their own account. Their registrations keep the name and email for ${DEFAULT_DELETED_RECORD_YEARS} years after the meeting, or the number of years an admin sets in Settings, and then the name and email are removed. What was registered for and what was paid stay. Someone who is an admin, chair, reviewer or judge must hand that role over first.`,
        who: EVERYONE,
        to: "/account",
        label: "Account",
      },
      {
        text: "The Privacy page tells the public what the site keeps and for how long, from the same numbers the nightly cleanup uses.",
        who: "Everyone",
        to: PAGES.privacy.path,
        label: PAGES.privacy.name,
      },
    ],
  },
];
