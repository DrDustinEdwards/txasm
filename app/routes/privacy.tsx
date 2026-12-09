import { Title } from "capsomer/react/text";
import { CONTACT_MESSAGE_MONTHS, SENSITIVE_DAYS_AFTER_MEETING } from "~/lib/retention-periods";
import { Stack } from "capsomer/react/stack";
import { Link } from "capsomer/react/link";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import type { Route } from "./+types/privacy";
import { SITE_HOST, pageHead } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { useSiteLabels } from "~/lib/use-site-labels";

export const headers = () => publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/privacy",
    name: PAGES.privacy.name,
    description: `What ${SITE_HOST} stores and which outside services it uses.`,
  });
}

export default function Privacy() {
  const labels = useSiteLabels();
  return (
    <Stack gap={7}>
      <Title as="h1" size={2}>
        {PAGES.privacy.name}
      </Title>
      <Stack gap={4}>
        <Title size={4}>Visitors</Title>
        <p className="cap-measure">
          Reading the site needs no account. Cloudflare hosts it and counts page views with
          Cloudflare Web Analytics, which sets no cookie and is off on the sign-in, account,
          submission and review pages. The only cookie a visitor gets is the one that remembers a
          light or dark choice, and only after choosing.
        </p>
      </Stack>
      <Stack gap={4}>
        <Title size={4}>Signed-In Accounts</Title>
        <Stack gap={3}>
          <p className="cap-measure">
            Your email address, and any passkey you add (its public half only).
          </p>
          <p className="cap-measure">
            Each sign-in session, for 30 days: your IP address, browser, and the city, region and
            country Cloudflare places the request in. Two cookies keep you signed in and recognize
            the device, one for the session and one for up to 400 days.
          </p>
          <p className="cap-measure">
            A history of sign-ins and account changes, shown on your account page and kept for a
            year.
          </p>
          <p className="cap-measure">
            The abstracts you submit, with their authors, affiliations and emails. They stay in the
            meeting archive for good, and deleting your account does not remove them.
          </p>
          <p className="cap-measure">
            Your meeting registrations: name, email, institution, what you registered for and
            whether it is paid, and, if you gave them, dietary needs, access needs and an emergency
            contact. The meeting's organizers see them. The meeting keeps your name, the email you
            registered with, what you registered for and whether it is paid as its attendance
            record. Deleting your account does not remove that, and nothing removes it later.
            Deleting your account does clear the dietary needs, access needs and emergency contact
            on your registrations.
          </p>
          <p className="cap-measure">
            Dietary needs, access needs and an emergency contact are also cleared{" "}
            {SENSITIVE_DAYS_AFTER_MEETING} days after the meeting ends, whether or not you delete
            your account.
          </p>
        </Stack>
        <p className="cap-measure">
          The sign-in form uses Cloudflare Turnstile to stop automated requests. You can delete your
          account from the account page.
        </p>
      </Stack>
      <Stack gap={4}>
        <Title size={4}>Paying Online</Title>
        <Stack gap={3}>
          <p className="cap-measure">
            When online payment is switched on, you pay through PayPal. This site sends PayPal the
            amount, the currency, the meeting's name and how many registrations the payment covers,
            and a reference number for the payment. You sign in and pay on PayPal's own pages, so
            this site never sees your PayPal password or card number.
          </p>
          <p className="cap-measure">
            PayPal tells this site whether the payment went through. The site keeps the payment
            amount, status and dates, and the identifiers PayPal gives the payment and its payer.
            They stay with the meeting's payment records. PayPal's own privacy policy covers what it
            keeps.
          </p>
        </Stack>
      </Stack>
      <Stack gap={4}>
        <Title size={4}>Membership and People Records</Title>
        <Stack gap={3}>
          <p className="cap-measure">
            A paid or no-charge registration makes you a member of the branch for a year past the
            end of that meeting. The site keeps a record of you as a person: your name, institution
            and the email addresses you have used, so your registrations, abstracts and service are
            joined up. Organizers can see these records and download the member list as a
            spreadsheet.
          </p>
          <p className="cap-measure">
            Officers, award winners and people who served at a meeting are named on public pages.
            Deleting your account removes your email address from your person record unless you are
            named on one of those pages.
          </p>
        </Stack>
      </Stack>
      <Stack gap={4}>
        <Title size={4}>Reviewers and Judges</Title>
        <p className="cap-measure">
          Reviewers and judges are recorded by name with their assignments, scores and comments, and
          any conflicts they declare. A meeting's chairs and the site's administrators see these.
          They stay with the meeting's records.
        </p>
      </Stack>
      <Stack gap={4}>
        <Title size={4}>Contact Form</Title>
        <p className="cap-measure">
          The contact form stores your name, email address and message for the branch's
          administrators. Messages are deleted after {CONTACT_MESSAGE_MONTHS} months. Cloudflare
          Turnstile checks the form to stop automated messages, and a message sent too often from
          one connection is refused.
        </p>
      </Stack>
      <Stack gap={4}>
        <Title size={4}>How Long Things Are Kept</Title>
        <p className="cap-measure">
          Sign-in sessions last 30 days and the sign-in history a year. Dietary needs, access needs
          and emergency contacts are cleared {SENSITIVE_DAYS_AFTER_MEETING} days after the meeting
          ends, and contact messages and the log of mail the site sent to presenters, reviewers and
          judges are deleted after {CONTACT_MESSAGE_MONTHS} months. Abstracts, attendance and
          payment records, and the service and award records on public pages stay as the branch's
          archive. The branch also keeps a nightly backup of the site's data, and a deletion does
          not change backups already made.
        </p>
      </Stack>
      <Stack gap={4}>
        <Title size={4}>Sponsors</Title>
        <p className="cap-measure">
          The sponsor registration link opens a form run by FormSmarts, which receives what you
          enter there. This site does not.
        </p>
      </Stack>
      <p className="cap-measure">
        {labels.short} does not sell this information or show ads. Questions go through the{" "}
        <Link to="/contact">contact page</Link>.
      </p>
    </Stack>
  );
}
