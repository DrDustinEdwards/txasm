import {
  CONTACT_MESSAGE_MONTHS,
  DEFAULT_DELETED_RECORD_YEARS,
  SENSITIVE_DAYS_AFTER_MEETING,
} from "../retention-periods";
import {
  ACCOUNT,
  AREA_NAMES,
  MEETINGS,
  PUBLIC_PAGES,
  SETTINGS,
  type FeatureSection,
} from "./types";

const EMAIL_FORWARDS = { to: "/admin/mail", label: "Email Forwards" } as const;

export const MESSAGE_SECTIONS: FeatureSection[] = [
  {
    id: "messages",
    title: "Messages and Email",
    intro: `Messages from visitors and the email the site sends; officers need the ${AREA_NAMES.messages} area for messages.`,
    items: [
      {
        name: "Contact Messages",
        text: "Messages from the Contact page are kept here and emailed to the contact address in Settings.",
        tag: "Officers",
        to: "/admin/messages",
        label: "Messages",
      },
      {
        name: "Reply and Handle",
        text: "Reply by email from the page, and mark a message handled.",
        tag: "Officers",
        to: "/admin/messages",
        label: "Messages",
      },
      {
        name: "Email Forwards",
        text: "Make addresses at the site's domain that forward to chosen inboxes. An inbox gets mail only after its owner confirms it.",
        tag: "Admins",
        ...EMAIL_FORWARDS,
      },
      {
        name: "Officers Address",
        text: "An address can forward to every current officer, following the Branch Officers page.",
        tag: "Admins",
        ...EMAIL_FORWARDS,
      },
      {
        name: "Automatic Emails",
        text: "The site emails people when they register, pay, are canceled, submit or withdraw an abstract, get a decision, or get a role.",
        tag: "Signed In",
      },
      {
        name: "Sent Email Log",
        text: "Search every email sent for a meeting and filter by kind. Each shows whether it was sent.",
        tag: "Chairs",
        ...MEETINGS,
      },
    ],
  },
  {
    id: "records",
    title: "Records, Backups and Privacy",
    intro: "What the site keeps, and for how long.",
    items: [
      {
        name: "Nightly Backups",
        text: "The database is backed up and uploaded files are copied every night.",
        tag: "Admins",
      },
      {
        name: "Private Details",
        text: `Dietary needs, access needs, and emergency contacts are removed ${SENSITIVE_DAYS_AFTER_MEETING} days after the meeting.`,
        tag: "Everyone",
      },
      {
        name: "Message Cleanup",
        text: `Contact messages and the record of sent email are deleted after ${CONTACT_MESSAGE_MONTHS} months.`,
        tag: "Admins",
      },
      {
        name: "Delete an Account",
        text: "People can delete their own account. An admin, chair, reviewer, or judge must hand that role over first.",
        tag: "Signed In",
        ...ACCOUNT,
      },
      {
        name: "Deleted Records",
        text: `A deleted account's registrations keep the name and email for ${DEFAULT_DELETED_RECORD_YEARS} years after the meeting, or the years set in Settings. Then they are removed.`,
        tag: "Admins",
        ...SETTINGS,
      },
      {
        name: "Privacy Page",
        text: "The public Privacy page states these periods from the same numbers the nightly cleanup uses.",
        tag: "Everyone",
        to: PUBLIC_PAGES.privacy.path,
        label: PUBLIC_PAGES.privacy.name,
      },
    ],
  },
];
