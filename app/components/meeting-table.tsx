import { Link } from "capsomer/react/link";
import { listAbstractsLink, listMeetingName } from "~/lib/meeting-display";
import type { PastMeeting } from "~/lib/meeting-archive.server";

/** The archive of past meetings as one table: each meeting (linking its own page) with its dates and host city, then its
 * abstracts, program and abstract book in their own columns. A phone stacks each meeting's cells. */
export function MeetingTable({ rows, labelledBy }: { rows: PastMeeting[]; labelledBy: string }) {
  return (
    <table className="meeting-table" aria-labelledby={labelledBy}>
      <thead>
        <tr>
          <th scope="col">Meeting</th>
          <th scope="col">Dates</th>
          <th scope="col">Place</th>
          <th scope="col">Abstracts</th>
          <th scope="col">Program</th>
          <th scope="col">Abstract Book</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((m) => (
          <tr key={m.slug}>
            <th scope="row">
              <Link to={`/meetings/${m.slug}`}>{listMeetingName(m.year, m.season)}</Link>
            </th>
            <td className="meeting-table-muted">{m.when}</td>
            <td className="meeting-table-muted">{m.city}</td>
            <td>
              {m.abstracts > 0 ? (
                <Link to={`/meetings/${m.slug}/abstracts`}>{listAbstractsLink(m.abstracts)}</Link>
              ) : null}
            </td>
            <td>{m.program ? <Link to={m.program.href}>Program</Link> : null}</td>
            <td>{m.book ? <Link to={m.book.href}>Abstract Book</Link> : null}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
