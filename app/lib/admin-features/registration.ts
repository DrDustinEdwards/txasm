import { AREA_NAMES, MEETINGS, PUBLIC_PAGES, SETTINGS, type FeatureSection } from "./types";

const MY_REGISTRATIONS = { to: "/my/registrations", label: "My Registrations" } as const;

export const REGISTRATION_SECTIONS: FeatureSection[] = [
  {
    id: "registration",
    title: "Registration and Payments",
    intro: `How people register and pay, and how organizers keep track; officers need the ${AREA_NAMES.registrations} area.`,
    items: [
      {
        name: "Register Online",
        text: "Sign in, choose a registration type and any add-ons. One account can register several people and pay once.",
        tag: "Signed In",
        to: PUBLIC_PAGES.meetings.path,
        label: PUBLIC_PAGES.meetings.name,
      },
      {
        name: "Set Fees",
        text: "Add registration types and add-ons, each with a price and a note. A fee marked not offered is left off the form.",
        tag: "Officers",
        ...MEETINGS,
      },
      {
        name: "Early Prices",
        text: "A fee can have an early price that ends on a date you choose.",
        tag: "Officers",
        ...MEETINGS,
      },
      {
        name: "Limited Places",
        text: "A fee can have a limit on places. A fee that is full cannot be chosen.",
        tag: "Officers",
        ...MEETINGS,
      },
      {
        name: "Free Registrations",
        text: "A registration that costs nothing is marked No charge when it is made.",
        tag: "Signed In",
      },
      {
        name: "Pay With PayPal",
        text: "People pay all their unpaid registrations for a meeting at once. Each is marked paid and the payer is emailed.",
        tag: "Signed In",
        ...MY_REGISTRATIONS,
      },
      {
        name: "Record a Check",
        text: "Record a check or other payment by hand, with its check or invoice number. Or mark a registration No charge.",
        tag: "Officers",
        ...MEETINGS,
      },
      {
        name: "Who Has Paid",
        text: "See who has paid and who owes, with the totals. Filter, search by name, email or institution, and download a spreadsheet.",
        tag: "Officers",
        ...MEETINGS,
      },
      {
        name: "Cancel a Registration",
        text: "Cancel or restore a registration. A paid one that is canceled is flagged as a refund due.",
        tag: "Officers",
        ...MEETINGS,
      },
      {
        name: "Cancel Your Own",
        text: "People can cancel their own registration while registration is open and it is not paid.",
        tag: "Signed In",
        ...MY_REGISTRATIONS,
      },
      {
        name: "Invoices and Receipts",
        text: "The person who registered can download an invoice, or a receipt once paid, as a PDF.",
        tag: "Signed In",
        ...MY_REGISTRATIONS,
      },
      {
        name: "PayPal Refunds",
        text: "The treasurer makes refunds in PayPal, not on this site. A registration paid online shows Refunded here once PayPal reports it.",
        tag: "Officers",
      },
      {
        name: "Refund Deadline",
        text: "A rule can stop refunds after a meeting's early registration deadline. The form, invoice and email then state the date.",
        tag: "Admins",
        ...SETTINGS,
      },
    ],
  },
  {
    id: "check-in",
    title: "Check-In and Certificates",
    intro: "What happens at the meeting, and the certificates after it.",
    items: [
      {
        name: "QR Check-In Codes",
        text: "Each registration gets a QR code on its registration page.",
        tag: "Signed In",
        to: PUBLIC_PAGES.meetings.path,
        label: PUBLIC_PAGES.meetings.name,
      },
      {
        name: "Check-In Desk",
        text: "Scan a ticket with the camera or type its code, or find a person by name. The desk says if they already checked in or still owe.",
        tag: "Officers",
        ...MEETINGS,
      },
      {
        name: "Name Badges",
        text: "Download all name badges as one PDF, eight to a sheet.",
        tag: "Officers",
        ...MEETINGS,
      },
      {
        name: "Certificate Wording",
        text: "Set the wording and two signers for each kind of certificate, or copy them from another meeting.",
        tag: "Chairs",
        ...MEETINGS,
      },
      {
        name: "Certificate Kinds",
        text: "Attendance is for people checked in, presentation for presenters of accepted abstracts, and award for recorded recipients.",
        tag: "Chairs",
      },
      {
        name: "Download Certificates",
        text: "Download all of one kind as one PDF, or one person's.",
        tag: "Chairs",
        ...MEETINGS,
      },
      {
        name: "Release Certificates",
        text: "Tick the release box and people can download their own certificate from their account.",
        tag: "Chairs",
        to: "/my/record",
        label: "My Record",
      },
    ],
  },
];
