import type { ReactNode } from "react";
import { ButtonLink } from "capsomer/react/link";
import { Title } from "capsomer/react/text";
import { PAGES } from "~/lib/page-names";
import { dateRange, placeLine } from "~/lib/meeting-display";
import "~/styles/meeting-band.css";

export type BandMeeting = {
  name: string;
  meetingStartsAt: Date | null;
  meetingEndsAt: Date | null;
  venueName: string | null;
  venueAddress?: string | null;
  city: string | null;
};

/**
 * A meeting on the branch's navy field, the way a society's meeting site opens: its name, when and where, what to do
 * now. The name is the home page's h1, in the page-title pattern every page
 * shares (Title size 2, in the same place under the header).
 */
export function MeetingBand({
  meeting,
  title,
  actions,
}: {
  meeting: BandMeeting;
  /** A page's own title in place of the meeting's name, which then heads the lines under it. */
  title?: string;
  actions?: ReactNode;
}) {
  const when = dateRange(meeting.meetingStartsAt, meeting.meetingEndsAt);
  const where = placeLine({ ...meeting, venueAddress: meeting.venueAddress ?? null });
  return (
    <section className="mb-band" data-page={title ? "" : undefined} aria-labelledby="mb-name">
      <div className="mb-text">
        <Title as="h1" size={2} id="mb-name">
          {title ?? meeting.name}
        </Title>
        {title ? <p className="mb-when">{meeting.name}</p> : null}
        {when ? <p className="mb-when">{when}</p> : null}
        {where ? <p className="mb-where">{where}</p> : null}
        {actions ? <div className="mb-actions">{actions}</div> : null}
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
        />{" "}
        <a
          className="mb-credit"
          href="https://commons.wikimedia.org/wiki/File:Escherichia_coli_O157-H7_CDC_ID-10071.tif"
        >
          <i>E. coli</i>, CDC / Janice Haney Carr
        </a>
      </div>
    </section>
  );
}

type OpenMeeting = BandMeeting & { slug: string };

/** The band for a meeting still to come: one button to its Registration page (fees, dates, register and submit, as
 * the old site had it). */
export function UpcomingBand({ meeting }: { meeting: OpenMeeting }) {
  return (
    <MeetingBand
      meeting={meeting}
      actions={
        <ButtonLink to={PAGES.registration.path} variant="primary" size="lg">
          {PAGES.registration.name}
        </ButtonLink>
      }
    />
  );
}
