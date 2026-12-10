import { PAGES } from "./page-names";
import {
  ADMINS,
  EVERYONE,
  MEETINGS,
  officersWith,
  type FeatureSection,
} from "./admin-features-shared";

// The registration and payments section of the Features page (admin-features.ts says how to keep it current).
export const REGISTRATION_SECTION: FeatureSection = {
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
      text: "Record a refund of any amount on the Registrations page once it has been sent, also for a paid registration that was canceled. When PayPal reports a refund of only part of a payment, each registration it covered shows Refund received, not assigned until you record whose it was.",
      ...MEETINGS,
    },
    {
      text: "A person can change a registration they made while registration is open: another type or other add-ons, priced as when registering, and confirmed after they see the new price. If it was paid and costs more, they pay only the difference; if it costs less, the amount owed back is flagged for organizers (none after the refund date, which the page says first). Organizers can change any registration until the meeting is complete.",
      who: EVERYONE,
      to: "/my/registrations",
      label: "My Registrations",
    },
    {
      text: "A registration can be handed to another person, by who made it while registration is open or by an organizer. The name and email change, the badge name, diet, access needs and emergency contact are cleared, and no money moves.",
      who: EVERYONE,
      to: "/my/registrations",
      label: "My Registrations",
    },
    {
      text: "A person registered by someone else sees that registration with their own check-in code once their email is confirmed on the site. They can add their own details, but cannot pay for, change or cancel it.",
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
};
