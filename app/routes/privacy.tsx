import "capsomer/legal-doc.css";
import { privacyPolicy } from "@drdustinedwards/site-helpers/privacy";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { LegalDoc } from "capsomer/react/legal-doc";
import { CONTACT_MESSAGE_MONTHS, SENSITIVE_DAYS_AFTER_MEETING } from "~/lib/retention-periods";
import { getDataAccess } from "~/lib/data-access";
import type { Route } from "./+types/privacy";
import { SITE_HOST, pageHead } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { THEME_COOKIE, THEME_PREF_KEY } from "~/lib/theme";
import { useSiteLabels } from "~/lib/use-site-labels";

// The network's one privacy page (Prelum's privacyPolicy) with this site's facts. The retention periods are the ones
// the nightly prune reads (lib/retention-periods.ts), so the page states what the job does.

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/privacy",
    name: PAGES.privacy.name,
    description: `What ${SITE_HOST} stores and which outside services it uses.`,
  });
}

/** The day this page's text last changed. */
const UPDATED = "2026-12-24";

export async function loader({ context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { deletedRecordYears } = await getDataAccess(env).settings.get();
  return { years: deletedRecordYears };
}

export default function Privacy({ loaderData }: Route.ComponentProps) {
  const { years } = loaderData;
  const labels = useSiteLabels();
  const policy = privacyPolicy({
    site: labels.short,
    host: SITE_HOST,
    contactPath: PAGES.contact.path,
    updated: UPDATED,
    // cloudflare.config.ts: logs on, one request in ten traced.
    traces: 0.1,
    analytics: { except: "the sign-in, account, submission, and review pages" },
    features: [
      {
        id: "accounts",
        title: "Accounts",
        blocks: [
          "Reading the site needs no account. An account holds your email address and any passkey you add (its public half only).",
          [
            "Each sign-in session, for 30 days: your IP address, browser, and the city, region, and country Cloudflare places the request in.",
            "A history of sign-ins and account changes, shown on your account page and kept for a year.",
            "The abstracts you submit, with their authors, affiliations, and emails. They stay in the meeting archive for good, and deleting your account does not remove them.",
          ],
          "The sign-in form uses Cloudflare Turnstile to stop automated requests.",
        ],
      },
      {
        id: "registrations",
        title: "Registrations and membership",
        blocks: [
          "A registration holds your name, email, institution, what you registered for, and whether it is paid, and, if you gave them, dietary needs, access needs, and an emergency contact. The meeting's organizers see them.",
          `Deleting your account clears the dietary needs, access needs, and emergency contact on your registrations at once. Your name and the email you registered with stay on the payment record until ${years} years after the meeting and are then removed from it. What was registered for and what was paid stay, with no name. Those three details are also cleared ${SENSITIVE_DAYS_AFTER_MEETING} days after the meeting ends, whether or not you delete your account.`,
          "A paid or no-charge registration makes you a member of the branch for a year past the end of that meeting. The site keeps a record of you as a person: your name, institution, and the email addresses you have used, so your registrations, abstracts, and service are joined up. Organizers can see these records and download the member list as a spreadsheet.",
          "A meeting's organizers may keep the name, email, and phone number of the people they plan it with, such as a venue or a caterer. Only the people who run the meeting see them.",
          "Officers, award winners, and people who served at a meeting are named on public pages. Deleting your account removes every email address you added; an address the branch filed for you stays if you are named on one of those pages. The branch's own membership list may still hold your line.",
        ],
      },
      {
        id: "reviewers",
        title: "Reviewers and judges",
        blocks: [
          "Reviewers and judges are recorded by name with their assignments, scores, and comments, and any conflicts they declare. A meeting's chairs and the site's administrators see these. They stay with the meeting's records.",
        ],
      },
      {
        id: "paying",
        title: "Paying online",
        blocks: [
          "When online payment is switched on, you pay through PayPal. This site sends PayPal the amount, the currency, the meeting's name, how many registrations the payment covers, and a reference number. You sign in and pay on PayPal's own pages, so this site never sees your PayPal password or card number.",
          "PayPal tells this site whether the payment went through. The site keeps the payment amount, status, and dates, and the identifiers PayPal gives the payment and its payer. They stay with the meeting's payment records.",
        ],
      },
      {
        id: "contact-form",
        title: "The contact form",
        blocks: [
          `The contact form stores your name, email address, and message for the branch's administrators. Messages are deleted after ${CONTACT_MESSAGE_MONTHS} months. Cloudflare Turnstile checks the form to stop automated messages, and a message sent too often from one connection is refused.`,
        ],
      },
    ],
    storage: [
      {
        name: THEME_COOKIE,
        kind: "cookie",
        does: "your light or dark choice, set only after you choose",
        lasts: "for a year",
      },
      {
        name: THEME_PREF_KEY,
        kind: "local storage",
        does: "the same choice",
        lasts: "until you clear your browser's data",
      },
      {
        name: ["__Secure-better-auth.session_token", "__Secure-better-auth.device"],
        kind: "cookie",
        does: "your sign-in, and the device it was made on; set only when you sign in",
        lasts: "30 days for the session and up to 400 days for the device",
      },
    ],
    recipients: [
      {
        name: "PayPal",
        does: "takes the payment when you pay online",
        policy: "https://www.paypal.com/us/legalhub/paypal/privacy-full",
      },
      {
        name: "FormSmarts",
        does: "runs the sponsor registration form that the sponsorship page links to, and receives what you enter there; this site does not",
        policy: "https://www.formsmarts.com/privacy",
      },
    ],
    retention: [
      `Sign-in sessions: 30 days. Sign-in history: a year. Dietary needs, access needs, and emergency contacts: ${SENSITIVE_DAYS_AFTER_MEETING} days after the meeting ends.`,
      `Contact messages and the log of the email this site sends: ${CONTACT_MESSAGE_MONTHS} months.`,
      `A registration of someone who deleted their account loses the name and email ${years} years after the meeting.`,
      "Abstracts, attendance, and payment records, and the service and award records on public pages: kept as the branch's archive.",
    ],
    choices: ["You can delete your account from your account page."],
  });
  return <LegalDoc title={policy.title} updated={policy.updated} sections={policy.sections} />;
}
