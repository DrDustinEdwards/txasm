import { Title } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Link } from "capsomer/react/link";
import { Pill } from "capsomer/react/status";
import type { Route } from "./+types/my.registrations";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireActor } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { checkInQr } from "~/lib/check-in-qr.server";
import { PAYMENT_STATUS_LABELS } from "~/lib/vocab";
import { RegistrationTickets } from "~/components/check-in-ticket";
import "~/styles/member.css";

export const handle = { hydrate: false };

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "My registrations"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireActor(request);
  const { env } = context.get(cloudflareContext);
  const rows = await getDataAccess(env).checkIn.mine(actor);
  const meetings = new Map<
    string,
    {
      name: string;
      slug: string;
      rows: Array<{ id: string; name: string; paid: string; ticket: ReturnType<typeof checkInQr> }>;
    }
  >();
  for (const row of rows) {
    if (!row.edition) continue;
    const group = meetings.get(row.editionId) ?? {
      name: row.edition.name,
      slug: row.edition.slug,
      rows: [],
    };
    group.rows.push({
      id: row.id,
      name: `${row.firstName} ${row.lastName}`,
      paid: PAYMENT_STATUS_LABELS[row.paymentStatus],
      ticket: checkInQr(env.BETTER_AUTH_URL, row.editionId, row.checkInCode),
    });
    meetings.set(row.editionId, group);
  }
  return { meetings: [...meetings.entries()].map(([id, group]) => ({ id, ...group })) };
}

export default function MyRegistrations({ loaderData }: Route.ComponentProps) {
  const { meetings } = loaderData;
  return (
    <div className="member-page">
      <div className="member-head">
        <Title as="h1" size={2}>
          My registrations
        </Title>
      </div>
      {meetings.length === 0 ? (
        <Empty kind="nothing-yet" title="You have not registered for a meeting yet." />
      ) : (
        meetings.map((meeting) => (
          <section key={meeting.id} aria-labelledby={`m-${meeting.id}`} className="member-section">
            <header>
              <Title as="h2" size={4} id={`m-${meeting.id}`}>
                {meeting.name}
              </Title>
              <Link to={`/meetings/${meeting.slug}/register`} data-no-prefetch>
                Registration and payment
              </Link>
            </header>
            <RegistrationTickets
              rows={meeting.rows.map((row) => ({
                id: row.id,
                name: row.name,
                ticket: row.ticket,
                note: <Pill>{row.paid}</Pill>,
              }))}
            />
          </section>
        ))
      )}
    </div>
  );
}
