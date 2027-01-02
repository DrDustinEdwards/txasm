import "capsomer/disclosure.css";
import "../styles/registration-info.css";
import { Stack } from "capsomer/react/stack";
import { Title } from "capsomer/react/text";
import { ButtonLink } from "capsomer/react/link";
import { Empty } from "capsomer/react/empty";
import { RichText } from "capsomer/react/trusted-html";
import { wrapRendered } from "@drdustinedwards/site-helpers/stored-render";
import { KeyDates } from "~/components/key-dates";
import { formatDeadline, refundSentence } from "~/lib/format";
import { dateRange, mapHref, venueLine } from "~/lib/meeting-display";
import type { RegistrationInfo as Info } from "~/lib/registration-info.server";
import { PAGES } from "~/lib/page-names";
import {
  ABSTRACT_LEVEL_LABELS,
  ABSTRACT_LEVELS,
  PRESENTATION_PREFERENCE_LABELS,
  PRESENTATION_PREFERENCES,
} from "~/lib/vocab";

/** The fees and add-ons, as the database has them: the early price and the day it ends beside the full one when any
 * has one. */
function FeeTable({ fees, addons }: Pick<Info["meeting"], "fees" | "addons">) {
  const early = [...fees, ...addons].some((f) => f.early);
  const rows = (lines: Info["meeting"]["fees"]) =>
    lines.map((fee) => (
      <tr key={fee.id}>
        <th scope="row">{fee.label}</th>
        {early ? (
          <>
            <td className="ri-num">{fee.early ?? "–"}</td>
            <td>{fee.early && fee.earlyUntil ? formatDeadline(fee.earlyUntil) : "–"}</td>
          </>
        ) : null}
        <td className="ri-num">{fee.amount}</td>
      </tr>
    ));
  return (
    <table className="ri-fees">
      <caption className="cap-sr-only">Registration fees</caption>
      <thead>
        <tr>
          <th scope="col">Registration type</th>
          {early ? (
            <>
              <th scope="col" className="ri-num">
                Early
              </th>
              <th scope="col">Early Until</th>
            </>
          ) : null}
          <th scope="col" className="ri-num">
            Fee
          </th>
        </tr>
      </thead>
      <tbody>{rows(fees)}</tbody>
      {addons.length > 0 ? (
        <tbody>
          <tr>
            <th scope="rowgroup" colSpan={early ? 4 : 2}>
              Add-ons (price each)
            </th>
          </tr>
          {rows(addons)}
        </tbody>
      ) : null}
    </table>
  );
}

const Dates = ({ rows }: { rows: [string, string | null][] }) => (
  <dl className="ri-dates">
    {rows
      .filter((row): row is [string, string] => row[1] !== null)
      .map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
  </dl>
);

const Names = ({ title, names }: { title: string; names: { id: string; name: string }[] }) => (
  <>
    <Title as="h3" size={5}>
      {title}
    </Title>
    <ul className="ri-names">
      {names.map((item) => (
        <li key={item.id}>{item.name}</li>
      ))}
    </ul>
  </>
);

/**
 * A meeting's Registration Information, laid out as the old site's Registration page: the meeting under the title,
 * registration and abstract submission side by side, then the meeting's own text from Carrel.
 */
export function RegistrationInfo({ meeting, page }: Info) {
  const when = dateRange(meeting.meetingStartsAt, meeting.meetingEndsAt);
  const where = venueLine(meeting.venueName, meeting.city);
  const dated = (d: Date | null) => (d ? formatDeadline(d) : null);
  return (
    <Stack gap={7}>
      <Stack as="header" gap={2}>
        <Title as="h1" size={2}>
          {PAGES.registration.name}
        </Title>
        {/* The spaces keep the parts apart in the page's Markdown copy and llms-full.txt, which read no CSS. */}
        <p className="ri-meeting">
          {meeting.name} {where ? <span>{where}</span> : null} {when ? <span>{when}</span> : null}
        </p>
        {meeting.venueAddress ? (
          <p className="ri-address">
            <a href={mapHref(meeting.venueName, meeting.venueAddress, meeting.city)} rel="noopener">
              {meeting.venueAddress}
            </a>
          </p>
        ) : null}
        {meeting.calendarHref ? (
          <div>
            <ButtonLink href={meeting.calendarHref} size="sm" download>
              Add to Calendar
            </ButtonLink>
          </div>
        ) : null}
      </Stack>

      <KeyDates steps={meeting.keyDates} />

      <div className="ri-columns">
        <section className="ri-part" aria-labelledby="ri-register">
          <Title as="h2" id="ri-register" size={4}>
            Meeting Registration
          </Title>
          <Dates rows={[["Registration closes", dated(meeting.registrationClosesAt)]]} />
          {meeting.fees.length > 0 ? (
            <FeeTable fees={meeting.fees} addons={meeting.addons} />
          ) : null}
          {meeting.refundsEndAt ? (
            <p className="ri-note">{refundSentence(meeting.refundsEndAt)}</p>
          ) : null}
          {meeting.payOnline ? <Dates rows={[["Online payment", meeting.payOnline]]} /> : null}
          {meeting.paymentInstructions ? (
            <p className="pay-instructions">{meeting.paymentInstructions}</p>
          ) : null}
          {meeting.registration === "open" ? (
            <>
              <div>
                <ButtonLink
                  to={`/meetings/${meeting.slug}/register`}
                  variant="primary"
                  size="lg"
                  data-no-prefetch
                >
                  Register Online
                </ButtonLink>
              </div>
              <p className="ri-note">One account can register several people and pay once.</p>
            </>
          ) : (
            <p className="ri-note">{meeting.registrationNote}</p>
          )}
        </section>

        <section className="ri-part" aria-labelledby="ri-submit">
          <Title as="h2" id="ri-submit" size={4}>
            Abstract Submission
          </Title>
          <Dates
            rows={[
              ["Deadline", dated(meeting.submissionDeadline)],
              ["Word limit", `${meeting.wordLimit} words`],
              ["Levels", ABSTRACT_LEVELS.map((level) => ABSTRACT_LEVEL_LABELS[level]).join(", ")],
              [
                "Oral or poster",
                PRESENTATION_PREFERENCES.map((p) => PRESENTATION_PREFERENCE_LABELS[p]).join(", "),
              ],
            ]}
          />
          {meeting.topics.length > 0 ? (
            <Names title="Topics" names={meeting.topics.map((name) => ({ id: name, name }))} />
          ) : null}
          {meeting.studentAwards.length > 0 ? (
            <>
              <Names title="Student Awards" names={meeting.studentAwards} />
              <div>
                <ButtonLink to={PAGES.awards.path} size="sm">
                  {PAGES.awards.name}
                </ButtonLink>
              </div>
            </>
          ) : null}
          {meeting.submission === "open" ? (
            <div>
              <ButtonLink to={`/submit/${meeting.slug}`} size="lg">
                Submit Online
              </ButtonLink>
            </div>
          ) : (
            <p className="ri-note">{meeting.submissionNote}</p>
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
        </section>
      </div>

      {meeting.organizers.length > 0 ? (
        <section className="ri-part" aria-labelledby="ri-organizers">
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
