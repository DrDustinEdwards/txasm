import { AREA_NAMES, PUBLIC_PAGES, SETTINGS, type FeatureSection } from "./types";

const MY_REGISTRATIONS = { to: "/my/registrations", label: "My Registrations" } as const;

export const REGISTRATION_SECTIONS: FeatureSection[] = [
  {
    id: "registration",
    title: "Registration and Payments",
    intro: `How people register and pay, and how organizers keep track; officers need the ${AREA_NAMES.registrations} area.`,
    items: [
      {
        name: "Register Online",
        text: "Sign in, then choose a registration type and any add-ons. One account can register several people and pay once.",
        tag: "Signed In",
        to: PUBLIC_PAGES.meetings.path,
        label: PUBLIC_PAGES.meetings.name,
      },
      {
        name: "Set Fees",
        text: "Add registration types and add-ons, each with a price and a note. A fee marked not offered is left off the form.",
        tag: "Officers",
        page: "fees",
      },
      {
        name: "Early Prices",
        text: "A fee can have an early price that ends on a date you choose.",
        tag: "Officers",
        page: "fees",
      },
      {
        name: "Limited Places",
        text: "A fee can have a limit on places. A fee that is full cannot be chosen.",
        tag: "Officers",
        page: "fees",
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
        page: "registrations",
      },
      {
        name: "Who Has Paid",
        text: "See who has paid and who owes, with the totals. Filter (including Balance due), search by name, email, or institution, and download a spreadsheet.",
        tag: "Officers",
        page: "registrations",
      },
      {
        name: "Email Everyone Registered",
        text: "Write to everyone registered for a meeting, or only those with a balance due, with parking, the schedule, or anything else. The page lists what was sent before.",
        tag: "Officers",
        page: "registrations",
      },
      {
        name: "What to Plan For",
        text: "Registrations counts what was ordered, fees and add-ons, for the venue and the caterer. The meeting's chair also sees the dietary and access answers counted as typed.",
        tag: "Officers",
        page: "registrations",
      },
      {
        name: "Add a Walk-In",
        text: "Register someone yourself from Registrations or the check-in desk, also after registration has closed. Then record their check or cash and check them in. The registration is theirs, not on your own account.",
        tag: "Officers",
        page: "registrations",
      },
      {
        name: "Cancel a Registration",
        text: "Cancel or restore a registration; both show in its history. A paid one that is canceled is flagged as a refund due, and one restored after its refund owes the price again.",
        tag: "Officers",
        page: "registrations",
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
        text: "The treasurer makes refunds in PayPal, not on this site. A registration paid online shows Refunded here once PayPal reports the whole payment refunded.",
        tag: "Officers",
      },
      {
        name: "Record a Refund",
        text: "Record a refund of any amount once it is sent, also for a canceled paid registration. A part refund PayPal reports shows Refund received, not assigned until you say whose it was. When someone paid more than once, choose which payment the refund returns.",
        tag: "Officers",
        page: "registrations",
      },
      {
        name: "Payments List",
        text: "Every payment for a meeting with who paid, what it covered, what PayPal took and kept, what was refunded and its PayPal transaction. Totals at the bottom, filters, and a spreadsheet download.",
        tag: "Officers",
        page: "payments",
      },
      {
        name: "Payment Disputes",
        text: "When PayPal reports a dispute or reverses a payment, the payment and its registrations are flagged and the organizers are emailed. Money PayPal gives back is recorded as a refund, never more than the payment took, and a resolved case can be marked handled.",
        tag: "Officers",
        page: "payments",
      },
      {
        name: "Unplaced PayPal Events",
        text: "A PayPal event that matches no payment is kept on the Payments list, with no personal details, until an admin marks it handled.",
        tag: "Admins",
        page: "payments",
      },
      {
        name: "Payment Problem Emails",
        text: "A person is emailed when their payment was a second payment, was for another amount than owed, could not be applied to a canceled registration, or was not accepted by PayPal.",
        tag: "Signed In",
        ...MY_REGISTRATIONS,
      },
      {
        name: "Price Stays As Shown",
        text: "The total shown when a person registers is what they pay, even if they pay after an early price ends. A checkout charges the amount shown on the page.",
        tag: "Signed In",
        ...MY_REGISTRATIONS,
      },
      {
        name: "Adjust a Total",
        text: "Correct a registration's total with a reason. Money already paid stays paid, so the person owes the difference or is owed it back, and the change is kept in the history.",
        tag: "Officers",
        page: "registrations",
      },
      {
        name: "Change a Registration",
        text: "While registration is open, a person can choose another type or add-ons and sees the new price first. A paid one that costs more pays only the difference; one that costs less shows the amount owed back. Organizers can change any registration until the meeting is complete.",
        tag: "Signed In",
        ...MY_REGISTRATIONS,
      },
      {
        name: "Hand Over a Registration",
        text: "Give a registration to another person. The name and email change, their private answers are cleared, and no money moves. If they registered themself, the new person takes control of it once signed in with that email; the earlier person keeps only their receipt, with no answers, ticket, or check-in code.",
        tag: "Signed In",
        ...MY_REGISTRATIONS,
      },
      {
        name: "Registered For You",
        text: "A person registered by someone else sees it with their own check-in code once their email is confirmed. They can add their own details, but cannot pay for, change, or cancel it.",
        tag: "Signed In",
        ...MY_REGISTRATIONS,
      },
      {
        name: "Refund Deadline",
        text: "A rule can stop refunds after a meeting's early registration deadline. The form, invoice, and email then state the date.",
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
        text: "Scan a ticket with the camera or type its code, or find a person by name. The desk says if they already checked in or still owe, and shows how many are in and how many have not arrived yet.",
        tag: "Officers",
        page: "check-in",
      },
      {
        name: "Name Badges",
        text: "Print name badges on Avery 5390 or 5392 inserts at true size: choose who, start on a partly used sheet, adjust for your printer, and print a test sheet first.",
        tag: "Officers",
        page: "badges",
      },
      {
        name: "Certificate Wording",
        text: "Set the wording and two signers for each kind of certificate, or copy them from another meeting.",
        tag: "Chairs",
        page: "certificates",
      },
      {
        name: "Certificate Kinds",
        text: "Attendance is for people checked in, presentation for presenters of accepted abstracts, and award for recorded recipients.",
        tag: "Chairs",
      },
      {
        name: "Download Certificates",
        text: "Search the certificates by name, narrow them to one kind, and download all of one kind as one PDF or one person's.",
        tag: "Chairs",
        page: "certificates",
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
