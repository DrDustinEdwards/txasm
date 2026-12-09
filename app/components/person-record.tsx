import { Link } from "capsomer/react/link";
import { yearText } from "~/lib/year-range";
import { Panel } from "capsomer/react/panel";
import { Text } from "capsomer/react/text";
import { RichText } from "capsomer/react/trusted-html";
import { termLabel } from "~/lib/data-access/officers";
import { MEETING_ROLE_LABELS, type MeetingRole } from "~/lib/vocab";
import "~/styles/member.css";
import { PersonLink } from "~/components/person-link";

/**
 * What the one person record holds, as the person's own page (My Record) and their public page (/people/<slug>) both show
 * it: terms served, service at meetings, awards received and mentored, accepted abstracts. The same panels, words and
 * links on both, so a change to the record reads the same everywhere.
 */
export function PersonRecordPanels({
  officers,
  roles,
  awards,
  mentored,
  abstracts,
}: {
  officers: Array<{
    id: string;
    role: string | null;
    term: string | null;
    termStart: number | null;
    termEnd: number | null;
  }>;
  roles: Array<{ id: string; role: MeetingRole; note: string | null; meeting: string }>;
  awards: Array<{ id: string; year: string; award: string; awardSlug: string }>;
  mentored: Array<{
    id: string;
    year: string;
    award: string;
    student: string;
    /** The student's profile slug, when they have a page. */
    studentProfile?: string | null;
  }>;
  abstracts: Array<{
    id: string;
    title: string;
    meeting: string;
    meetingSlug: string;
    /** Whether the meeting's abstract pages are public, so the title can link to its page. */
    linked?: boolean;
  }>;
}) {
  return (
    <>
      {officers.length > 0 ? (
        <Panel title="Service to the Branch" count={officers.length}>
          <ul className="member-timeline">
            {officers.map((o) => (
              <li key={o.id}>
                <span className="when">{termLabel(o) || "Term not recorded"}</span>
                <Link to="/branch-officers">{o.role ?? "Advisory Board"}</Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {roles.length > 0 ? (
        <Panel title="Service at Meetings" count={roles.length}>
          <ul className="member-timeline">
            {roles.map((r) => (
              <li key={r.id}>
                <span className="when">{r.meeting}</span>
                <span>
                  {MEETING_ROLE_LABELS[r.role]}
                  {r.note ? (
                    <Text as="span" tone="muted">
                      {" "}
                      ({r.note})
                    </Text>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {awards.length + mentored.length > 0 ? (
        <Panel title="Awards" count={awards.length + mentored.length}>
          <ul className="member-timeline">
            {awards.map((a) => (
              <li key={a.id}>
                <span className="when">{yearText(a.year)}</span>
                <Link to={`/awards/${a.awardSlug}`}>{a.award}</Link>
              </li>
            ))}
            {mentored.map((a) => (
              <li key={a.id}>
                <span className="when">{yearText(a.year)}</span>
                <span>
                  Mentor of <PersonLink name={a.student} profile={a.studentProfile} />, {a.award}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {abstracts.length > 0 ? (
        <Panel title="Accepted Abstracts" count={abstracts.length}>
          <ul className="member-timeline">
            {abstracts.map((a) => (
              <li key={a.id}>
                <span className="when">{a.meeting}</span>
                {a.linked ? (
                  <Link to={`/meetings/${a.meetingSlug}/abstracts/${a.id}`}>
                    <RichText as="span" html={a.title} fallback="Untitled abstract" />
                  </Link>
                ) : (
                  <RichText as="span" html={a.title} fallback="Untitled abstract" />
                )}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </>
  );
}
