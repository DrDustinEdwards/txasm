import { STATE_NAME } from "../brand";
import { DEFAULT_ACTIVE_MONTHS } from "../vocab";
import { ACCOUNT, AREA_NAMES, SETTINGS, type FeatureSection } from "./types";

export const PEOPLE_SECTIONS: FeatureSection[] = [
  {
    id: "people",
    title: "Members and People",
    intro: `Who belongs to the branch and who is in the records; officers need the ${AREA_NAMES.people} area.`,
    items: [
      {
        name: "Membership Rules",
        text: "Someone is a member from the day they register until a year after the meeting ends, once the registration is paid or marked No charge. Everyone on the branch's membership list is a member for a year from the day the list was received.",
        tag: "Officers",
        to: "/admin/members",
        label: "Members",
      },
      {
        name: "Members List",
        text: "See current and lapsed members, with how each became one, and download either list. A button rebuilds memberships from the registrations.",
        tag: "Officers",
        to: "/admin/members",
        label: "Members",
      },
      {
        name: "Load the Membership List",
        text: "Match the branch's staged membership list to people by email, then by name and school, or add new people. Preview the counts first. Imported addresses sign nobody in.",
        tag: "Officers",
        to: "/admin/members",
        label: "Members",
      },
      {
        name: "People Records",
        text: "One record per person, searched by name or institution. Edit the name, institution, and ORCID, and add other spellings.",
        tag: "Officers",
        to: "/admin/people",
        label: "People",
      },
      {
        name: "Other Schools",
        text: "Record any school a person is or was at, with optional years, beside the one on their record. Name matching reads them all, so a name printed at an old or a second school finds the same person.",
        tag: "Officers",
        to: "/admin/people",
        label: "People",
      },
      {
        name: "Bounced Addresses",
        text: "When mail to an address bounces for good or is reported as spam, the site records it with the date beside the address on the person's record and stops mailing it. Clear the bounce if the person gives that address again.",
        tag: "Officers",
        to: "/admin/people",
        label: "People",
      },
      {
        name: "Merge People",
        text: "Merge two records when they are the same person.",
        tag: "Officers",
        to: "/admin/people",
        label: "People",
      },
      {
        name: "Match Names",
        text: "Buttons match officers, award recipients, mentors, and authors to people. Uncertain matches, and names on the membership list at another school, are listed to review: Same Person files a member under the person on file, Add as New Person makes a new one.",
        tag: "Officers",
        to: "/admin/people/review",
        label: "Names to Review",
      },
      {
        name: "School Names",
        text: "Record other ways a school is written, such as UTSA, and its former names with the last year used, so they count as one school. Old records keep the old name; forms offer only current names.",
        tag: "Officers",
        to: "/admin/people/schools",
        label: "School Names",
      },
      {
        name: "Active Members",
        text: `A person is active when their last meeting is within ${DEFAULT_ACTIVE_MONTHS} months. An admin can change that.`,
        tag: "Admins",
        ...SETTINGS,
      },
    ],
  },
  {
    id: "access",
    title: "Officers and Access",
    intro: "Who may open what in the admin area, and how people sign in.",
    items: [
      {
        name: "Officer Access",
        text: "Choose which parts of the admin area each current officer can open. The officer must have signed in once with the email you enter.",
        tag: "Admins",
        to: "/admin/officers",
        label: "Branch Officers",
      },
      {
        name: "When Access Ends",
        text: "Access ends when an officer's line moves to past officers, goes to someone else, or is removed.",
        tag: "Admins",
        to: "/admin/officers",
        label: "Branch Officers",
      },
      {
        name: "Meeting Roles",
        text: "Chairs, reviewers, and judges get access from the meeting they serve. A chair opens the Chair Portal.",
        tag: "Chairs",
        to: "/chair",
        label: "Chair Portal",
      },
      {
        name: "Who Is an Admin",
        text: "The site's owner sets who is an admin. An admin can open every page and chairs every meeting.",
        tag: "Admins",
      },
      {
        name: "View As",
        text: "An admin can see the site as a chair, reviewer, judge, or member of a meeting, from the account menu. Exit on the banner ends it.",
        tag: "Admins",
      },
      {
        name: "Admin From Claude",
        text: "TXASM Admin, an MCP server, lets the main admin ask Claude what waits, check meetings and names to review, load the membership list, and email presenters their times. Every change shows a preview first.",
        tag: "Admins",
      },
      {
        name: "Sign In",
        text: "People sign in with a passkey or an emailed link. There are no passwords.",
        tag: "Everyone",
      },
      {
        name: "Account Settings",
        text: "People can change their name and email, add addresses, manage passkeys, and see their signed-in devices.",
        tag: "Signed In",
        ...ACCOUNT,
      },
    ],
  },
  {
    id: "content",
    title: "Site Content",
    intro: `Lists and files officers keep up to date; officers need the ${AREA_NAMES.content} area.`,
    items: [
      {
        name: "Officer Lists",
        text: "Keep current officers, the advisory board, and past officers, with role, affiliation, location, and term.",
        tag: "Officers",
        to: "/admin/officers",
        label: "Branch Officers",
      },
      {
        name: "Upload Documents",
        text: "Upload newsletters, abstract books, and programs as PDFs up to 50 MB, and brand images up to 5 MB.",
        tag: "Officers",
        to: "/admin/documents",
        label: "Documents",
      },
      {
        name: "Publish Documents",
        text: "A document is public only while it is published. Publish it when you upload it or later.",
        tag: "Officers",
        to: "/admin/documents",
        label: "Documents",
      },
      {
        name: "The Trail",
        get text() {
          return `Keep each meeting's year, season, and host city, and the national meetings held in ${STATE_NAME}.`;
        },
        tag: "Officers",
        to: "/admin/trail",
        label: "Trail",
      },
      {
        name: "Trail Cities",
        text: "Add cities with their place on the map.",
        tag: "Officers",
        to: "/admin/trail",
        label: "Trail",
      },
      {
        name: "Media Kit",
        text: "Download the logo in SVG and PNG, and see the brand colors, typefaces, and name for flyers, slides, and social posts.",
        tag: "Officers",
        to: "/admin/media-kit",
        label: "Media Kit",
      },
      {
        name: "Site Settings",
        text: "Set the site's names, contact email, footer links, default word limit, active months, refund rule, and how long deleted accounts' records stay.",
        tag: "Admins",
        ...SETTINGS,
      },
    ],
  },
];
