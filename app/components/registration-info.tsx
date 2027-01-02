import "capsomer/disclosure.css";
import "../styles/registration-info.css";
import "capsomer/button.css";
import { Button } from "capsomer/react/button";
import { formatDate } from "capsomer/behavior/time";
import { Stack } from "capsomer/react/stack";
import { Title } from "capsomer/react/text";
import { ButtonLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { RichText } from "capsomer/react/trusted-html";
import { wrapRendered } from "@drdustinedwards/site-helpers/stored-render";
import { KeyDates } from "~/components/key-dates";
import { MeetingBand } from "~/components/meeting-band";
import { DATE_MEDIUM, refundSentence } from "~/lib/format";
import { mapHref } from "~/lib/meeting-display";
import type { RegistrationInfo as Info } from "~/lib/registration-info.server";
import { PAGES } from "~/lib/page-names";

/** The fees and add-ons, as the database has them: the early price beside the regular one when any fee has one. The
 * day early prices end is in Key Dates; it has a column here only when fees end theirs on different days. */
function FeeTable({ fees, addons }: Pick<Info["meeting"], "fees" | "addons">) {
  const days = new Set(
    [...fees, ...addons].flatMap((f) => (f.early && f.earlyUntil ? [+f.earlyUntil] : [])),
  );
  const early = days.size > 0;
  const perFee = days.size > 1;
  const rows = (lines: Info["meeting"]["fees"]) =>
    lines.map((fee) => (
      <tr key={fee.id}>
        <th scope="row">{fee.label}</th>
        {early ? <td className="ri-num">{fee.early}</td> : null}
        {perFee ? (
          <td>{fee.early && fee.earlyUntil ? formatDate(fee.earlyUntil, DATE_MEDIUM) : null}</td>
        ) : null}
        <td className="ri-num">{fee.amount}</td>
      </tr>
    ));
  return (
    <table className="ri-fees">
      <caption className="cap-sr-only">Registration fees</caption>
      <thead>
        <tr>
          <th scope="col">Registration Type</th>
          {early ? (
            <th scope="col" className="ri-num">
              Early
            </th>
          ) : null}
          {perFee ? <th scope="col">Early Until</th> : null}
          <th scope="col" className="ri-num">
            {early ? "Regular" : "Fee"}
          </th>
        </tr>
      </thead>
      <tbody>{rows(fees)}</tbody>
      {addons.length > 0 ? (
        <tbody>
          <tr>
            <th scope="rowgroup" colSpan={2 + +early + +perFee}>
              Add-Ons
            </th>
          </tr>
          {rows(addons)}
        </tbody>
      ) : null}
    </table>
  );
}

/**
 * A meeting's Registration Information, laid out as the old site's Registration page: the meeting on the navy band
 * under the title, its dates, registration and abstract submission as two cards side by side with one action each at
 * the foot, then the meeting's own text from Carrel. Each fact is said once: the dates are Key Dates', and what an
 * abstract needs is asked on its form.
 */
export function RegistrationInfo({ meeting, page }: Info) {
  return (
    <Stack gap={7}>
      <MeetingBand
        title={PAGES.registration.name}
        meeting={meeting}
        actions={
          <>
            {meeting.calendarHref ? (
              <ButtonLink href={meeting.calendarHref} download>
                Add to Calendar
              </ButtonLink>
            ) : null}
            {meeting.venueAddress ? (
              <ButtonLink
                href={mapHref(meeting.venueName, meeting.venueAddress, meeting.city)}
                rel="noopener"
              >
                Directions
              </ButtonLink>
            ) : null}
          </>
        }
      />

      <KeyDates steps={meeting.keyDates} />

      <div className="ri-columns">
        <section className="ri-part" aria-labelledby="ri-register">
          <Title as="h2" id="ri-register" size={4}>
            Meeting Registration
          </Title>
          {meeting.fees.length > 0 ? (
            <FeeTable fees={meeting.fees} addons={meeting.addons} />
          ) : null}
          {meeting.refundsEndAt ? (
            <p className="ri-note">{refundSentence(meeting.refundsEndAt)}</p>
          ) : null}
          {meeting.paymentInstructions ? (
            <p className="pay-instructions">{meeting.paymentInstructions}</p>
          ) : null}
          <div className="ri-action">
            {meeting.registration === "open" ? (
              <>
                <ButtonLink
                  to={`/meetings/${meeting.slug}/register`}
                  variant="primary"
                  size="lg"
                  data-no-prefetch
                >
                  Register Online
                </ButtonLink>
                <p className="ri-note">
                  One account can register several people and pay once
                  {meeting.payOnline ? ` with ${meeting.payOnline}` : ""}.
                </p>
              </>
            ) : (
              <Button variant="primary" size="lg" disabledReason={meeting.registrationNote}>
                Register Online
              </Button>
            )}
          </div>
        </section>

        <div className="ri-side">
          <section className="ri-part" aria-labelledby="ri-submit">
            <Title as="h2" id="ri-submit" size={4}>
              Abstract Submission
            </Title>
            <p className="ri-note">{meeting.wordLimit} word limit.</p>
            <div className="ri-action">
              {meeting.submission === "open" ? (
                <ButtonLink to={`/submit/${meeting.slug}`} variant="primary" size="lg">
                  Submit Abstract
                </ButtonLink>
              ) : (
                <Button variant="primary" size="lg" disabledReason={meeting.submissionNote}>
                  Submit Abstract
                </Button>
              )}
              {meeting.programOut ? (
                <div className="cap-cluster">
                  <ButtonLink to={`/meetings/${meeting.slug}/program`} size="lg">
                    Program
                  </ButtonLink>
                  {meeting.abstractsOut ? (
                    <ButtonLink to={`/meetings/${meeting.slug}/abstracts`} size="lg">
                      Abstracts
                    </ButtonLink>
                  ) : null}
                </div>
              ) : null}
            </div>
          </section>
          {meeting.hasSponsorLevels ? (
            <section className="ri-part" aria-labelledby="ri-sponsor">
              <Title as="h2" id="ri-sponsor" size={4}>
                Sponsorship
              </Title>
              <div className="ri-action">
                <ButtonLink to={PAGES.sponsorship.path} size="lg">
                  Sponsor Levels and Rates
                </ButtonLink>
              </div>
            </section>
          ) : null}
        </div>
      </div>

      {meeting.organizers.length > 0 ? (
        <section className="ri-organizers" aria-labelledby="ri-organizers">
          <Title as="h2" id="ri-organizers" size={4}>
            Organizers
          </Title>
          <ul className="ri-names">
            {meeting.organizers.map((person) => (
              <li key={person.id}>
                {person.name ? `${person.name} ` : null}
                <a href={`mailto:${person.email}`}>{person.email}</a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {page ? (
        <RichText
          className="page-prose ri-prose"
          html={wrapRendered(page.html, page.renderVersion)}
        />
      ) : null}
    </Stack>
  );
}

/** The page when no meeting is coming up. */
export function NoMeetingYet() {
  return (
    <Stack gap={7}>
      <Title as="h1" size={2}>
        {PAGES.registration.name}
      </Title>
      <Empty kind="nothing-yet" title="Registration for the next meeting is not open yet." />
    </Stack>
  );
}
