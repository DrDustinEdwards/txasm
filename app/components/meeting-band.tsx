import type { ReactNode } from "react";
import { formatDate } from "capsomer/behavior/time";
import { ButtonLink } from "capsomer/react/link";
import { DATE_TIME } from "~/lib/format";
import { dateRange, venueLine } from "~/lib/meeting-display";
import "~/styles/meeting-band.css";

export type BandMeeting = {
  name: string;
  meetingStartsAt: Date | null;
  meetingEndsAt: Date | null;
  venueName: string | null;
  city: string | null;
};

/**
 * A meeting set large on the branch's navy field, the way a society's meeting site opens: its name, when and where,
 * what to do now, and the deadlines with the days left. `lead` goes above the name (the home page's h1).
 */
export function MeetingBand({
  meeting,
  lead,
  level = 2,
  actions,
  deadlines = [],
}: {
  meeting: BandMeeting;
  lead?: ReactNode;
  level?: 1 | 2;
  actions?: ReactNode;
  deadlines?: { label: string; at: Date | null }[];
}) {
  const H = level === 1 ? "h1" : "h2";
  const when = dateRange(meeting.meetingStartsAt, meeting.meetingEndsAt);
  const where = venueLine(meeting.venueName, meeting.city);
  const due = deadlines.filter((d): d is { label: string; at: Date } => d.at !== null);
  return (
    <section className="mb-band" aria-labelledby="mb-name">
      <div className="mb-text">
        {lead}
        <H className="mb-name" id="mb-name">
          {meeting.name}
        </H>
        {when ? <p className="mb-when">{when}</p> : null}
        {where ? <p className="mb-where">{where}</p> : null}
        {actions ? <div className="mb-actions">{actions}</div> : null}
        {due.length > 0 ? (
          <dl className="mb-dates">
            {due.map((d) => (
              <div key={d.label}>
                <dt>{d.label}</dt>
                <dd>
                  {formatDate(d.at, DATE_TIME)}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
      <div className="mb-picture">
        <img
          src="/images/e-coli-sem.webp"
          srcSet="/images/e-coli-sem-800.webp 800w, /images/e-coli-sem.webp 1600w"
          sizes="(min-width: 60rem) 50vw, 100vw"
          width={1600}
          height={913}
          alt=""
          fetchPriority="high"
        />
        <a
          className="mb-credit"
          href="https://commons.wikimedia.org/wiki/File:Escherichia_coli_O157-H7_CDC_ID-10071.tif"
        >
          E. coli, CDC / Janice Haney Carr, public domain
        </a>
      </div>
    </section>
  );
}

type OpenMeeting = BandMeeting & {
  slug: string;
  registration: string;
  registrationClosesAt: Date | null;
  submission: string;
  submissionDeadline: Date | null;
};

/** The band for a meeting still to come: register and submit while they are open, with their deadlines. */
export function UpcomingBand({ meeting, lead }: { meeting: OpenMeeting; lead?: ReactNode }) {
  const registerOpen = meeting.registration === "open";
  const submitOpen = meeting.submission === "open";
  return (
    <MeetingBand
      meeting={meeting}
      lead={lead}
      actions={
        <>
          {registerOpen ? (
            <ButtonLink
              to={`/meetings/${meeting.slug}/register`}
              variant="primary"
              size="lg"
              data-no-prefetch
            >
              Register
            </ButtonLink>
          ) : null}
          {submitOpen ? (
            <ButtonLink
              to={`/submit/${meeting.slug}`}
              variant={registerOpen ? undefined : "primary"}
              size="lg"
            >
              Submit an abstract
            </ButtonLink>
          ) : null}
        </>
      }
      deadlines={[
        { label: "Abstracts due", at: submitOpen ? meeting.submissionDeadline : null },
        { label: "Registration closes", at: registerOpen ? meeting.registrationClosesAt : null },
      ]}
    />
  );
}
