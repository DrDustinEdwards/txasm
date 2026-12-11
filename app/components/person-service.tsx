import { formatDate } from "capsomer/behavior/time";
import { DATE_MEDIUM } from "~/lib/format";
import { Link } from "capsomer/react/link";
import {
  MEETING_ROLE_LABELS,
  MEETING_TIE_LABELS,
  MEETING_TIES,
  type MeetingRole,
  type MembershipKind,
  type MeetingTie,
} from "~/lib/vocab";

const DAY = DATE_MEDIUM;

/** One sentence on a person's membership, for their own record and the admin's page for them. */
export function MembershipLine({
  membership,
}: {
  membership: {
    kind: MembershipKind;
    endsAt: Date;
    current: boolean;
    meeting: string | null;
    category: string | null;
  } | null;
}) {
  if (!membership)
    return <>Not a member yet. Membership starts when a registration is paid, or has no charge.</>;
  const from =
    membership.kind === "list"
      ? `, from the branch's membership list${membership.category ? ` (${membership.category})` : ""}`
      : membership.meeting
        ? `, from registering for ${membership.meeting}`
        : "";
  return membership.current ? (
    <>
      Member until {formatDate(membership.endsAt, DAY)}
      {from}.
    </>
  ) : (
    <>
      Membership ended {formatDate(membership.endsAt, DAY)}
      {from}.
    </>
  );
}

/** The meetings a person served at. `printed` adds the name as the row prints it, for the admin. */
export function ServedList({
  roles,
  printed = false,
}: {
  roles: { id: string; role: MeetingRole; name: string; note: string | null; meeting: string }[];
  printed?: boolean;
}) {
  return (
    <ul>
      {roles.map((r) => (
        <li key={r.id}>
          {MEETING_ROLE_LABELS[r.role]}, {r.meeting}
          {r.note ? ` (${r.note})` : ""}
          {printed ? `: printed as ${r.name}` : ""}
        </li>
      ))}
    </ul>
  );
}

/** The meetings the record ties a person to, newest first, each with how it is known. */
export function MeetingsList({
  meetings,
}: {
  meetings: {
    editionId: string;
    slug: string;
    name: string;
    ties: MeetingTie[];
    linked?: boolean;
  }[];
}) {
  return (
    <ul className="divided" aria-label="Meetings">
      {meetings.map((m) => (
        <li key={m.editionId} className="row-pad">
          {m.linked === false ? m.name : <Link to={`/meetings/${m.slug}`}>{m.name}</Link>}:{" "}
          {MEETING_TIES.filter((tie) => m.ties.includes(tie))
            .map((tie) => MEETING_TIE_LABELS[tie])
            .join(", ")}
        </li>
      ))}
    </ul>
  );
}
