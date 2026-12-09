import type { ReactNode } from "react";
import { Qr } from "capsomer/react/qr";
import { Text } from "capsomer/react/text";
import type { CheckInQr } from "~/lib/check-in-qr.server";
import "capsomer/qr.css";

/** A registration's check-in code: the QR a desk scans, and the same code in letters for a desk that types. */
function CheckInTicket({ ticket, name }: { ticket: CheckInQr; name: string }) {
  return (
    <Qr
      url={ticket.url}
      modules={ticket.modules}
      label={`Check-in QR code for ${name}`}
      showUrl={false}
      caption={
        <Text as="span" size="small">
          Check-in code <strong className="tabular">{ticket.code}</strong>
        </Text>
      }
    />
  );
}

export interface TicketRow {
  id: string;
  name: string;
  ticket: CheckInQr;
  note?: ReactNode;
}

/** The check-in codes of the registrations an account made, one QR each, for the page that confirms them. */
export function RegistrationTickets({
  rows,
  headings = true,
}: {
  rows: TicketRow[];
  headings?: boolean;
}) {
  return (
    <ul className="ticket-list">
      {rows.map((row) => (
        <li key={row.id}>
          {headings ? <strong>{row.name}</strong> : null}
          {row.note}
          <CheckInTicket ticket={row.ticket} name={row.name} />
        </li>
      ))}
    </ul>
  );
}
