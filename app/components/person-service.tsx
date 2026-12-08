import { formatDate } from "capsomer/behavior/time";
import { DATE_MEDIUM } from "~/lib/format";
import { MEETING_ROLE_LABELS, type MeetingRole } from "~/lib/vocab";

const DAY = DATE_MEDIUM;

/** One sentence on a person's membership, for their own record and the admin's page for them. */
export function MembershipLine({
  membership,
}: {
  membership: { endsAt: Date; current: boolean; meeting: string | null } | null;
}) {
  if (!membership)
    return <>Not a member yet. Membership starts when a registration is paid, or has no charge.</>;
  const from = membership.meeting ? `, from registering for ${membership.meeting}` : "";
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
