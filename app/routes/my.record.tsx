import { Text, Title } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Link } from "capsomer/react/link";
import type { Route } from "./+types/my.record";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { joinMeta } from "~/lib/format";
import { schoolLine } from "~/lib/person-schools";
import { Panel } from "capsomer/react/panel";
import { requireActor } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { PersonRecordPanels } from "~/components/person-record";
import { MeetingsList, MembershipLine } from "~/components/person-service";
import { MyCertificates, MyPagesNav } from "~/components/member-parts";
import "~/styles/member.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "My Record"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor, user } = await requireActor(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [record, certificates] = await Promise.all([
    da.people.recordForEmail(user.email),
    da.certificates.mine(actor),
  ]);
  return { record, certificates };
}

export default function MyRecord({ loaderData }: Route.ComponentProps) {
  const { record, certificates } = loaderData;
  if (!record) {
    return (
      <div className="member-page">
        <div className="member-head">
          <Title as="h1" size={2}>
            My Record
          </Title>
          <MyPagesNav current="/my/record" />
        </div>
        {certificates.length === 0 ? (
          <Empty
            kind="nothing-yet"
            title="Your record appears when your registration is paid or an organizer links your abstracts."
            action={
              <Link to="/my/abstracts" className="member-tap">
                See your submitted abstracts
              </Link>
            }
          />
        ) : null}
        {/* A certificate goes by the account and its addresses, so it needs no person record. */}
        <MyCertificates certificates={certificates} panel />
      </div>
    );
  }
  const { person, schools, officers, awards, mentored, abstracts, roles, membership } = record;
  const none =
    officers.length +
      roles.length +
      awards.length +
      mentored.length +
      abstracts.length +
      record.meetings.length +
      certificates.length ===
    0;
  return (
    <div className="member-page">
      <div className="member-head">
        <Title as="h1" size={2}>
          My Record
        </Title>
        <p>{joinMeta([person.displayName, person.institution])}</p>
        {schools.length > 0 ? (
          <p className="member-facts">Also: {schools.map(schoolLine).join("; ")}</p>
        ) : null}
        <MyPagesNav current="/my/record" />
        <p className="member-facts">
          <MembershipLine membership={membership} />
        </p>
      </div>

      {none ? (
        <Empty
          kind="nothing-yet"
          title="No service, awards, or accepted abstracts are on record yet."
        />
      ) : null}

      <PersonRecordPanels
        officers={officers}
        roles={roles}
        awards={awards}
        mentored={mentored}
        abstracts={abstracts}
      />

      {record.meetings.length ? (
        <Panel title="Meetings" count={record.meetings.length}>
          <MeetingsList meetings={record.meetings} />
        </Panel>
      ) : null}

      <MyCertificates certificates={certificates} panel />

      <Text size="small" tone="muted">
        Your email addresses are on your <Link to="/account">account page</Link>. Something missing
        or wrong? <Link to="/contact">Tell the branch</Link>.
      </Text>
    </div>
  );
}
