import { Text, Title } from "capsomer/react/text";
import { Empty } from "capsomer/react/empty";
import { Link } from "capsomer/react/link";
import type { Route } from "./+types/my.record";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { readForm } from "@dustinedwards/site-runtime/body";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { data, useActionData } from "react-router";
import { IntentForm } from "~/components/intent-form";
import { joinMeta } from "~/lib/format";
import { Panel } from "capsomer/react/panel";
import { requireActor, requireUser } from "~/lib/auth.server";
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
  const [record, page, certificates] = await Promise.all([
    da.people.recordForEmail(user.email),
    da.people.ownPage(user),
    da.certificates.mine(actor),
  ]);
  return { record, page, certificates };
}

// Hiding or showing the person's own public page (/people/<slug>). A write under /my purges the stored pages
// (workers/app.ts purgeAfter), so the page and the links to it go or come back at once.
export async function action({ request, context }: Route.ActionArgs) {
  const user = await requireUser(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, 1024);
  if (form.get("intent") !== "page") return data({ error: "Unknown action." }, { status: 400 });
  const hidden = form.get("hidden") === "1";
  await da.people.setOwnPageHidden(user, hidden);
  return { ok: hidden ? "Your page is hidden." : "Your page is shown." };
}

export default function MyRecord({ loaderData }: Route.ComponentProps) {
  const { record, page, certificates } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  if (!record) {
    return (
      <div className="member-page">
        <div className="member-head">
          <Title as="h1" size={2}>
            My Record
          </Title>
          <MyPagesNav current="/my/record" />
        </div>
        <Empty
          kind="nothing-yet"
          title="Your record appears when your registration is paid or an organizer links your abstracts."
          action={<Link to="/my/abstracts">See your submitted abstracts</Link>}
        />
      </div>
    );
  }
  const { person, officers, awards, mentored, abstracts, roles, membership } = record;
  const none =
    officers.length + roles.length + awards.length + mentored.length + abstracts.length === 0;
  return (
    <div className="member-page">
      <div className="member-head">
        <Title as="h1" size={2}>
          My Record
        </Title>
        <p>{joinMeta([person.displayName, person.institution])}</p>
        <MyPagesNav current="/my/record" />
        <p className="member-facts">
          <MembershipLine membership={membership} />
        </p>
      </div>

      {none ? (
        <Empty
          kind="nothing-yet"
          title="No service, awards or accepted abstracts are on record yet."
        />
      ) : null}

      <FormStatus status={status} />

      {page?.qualifies ? (
        <Panel title="Your Public Page">
          <IntentForm
            intent="page"
            fields={{ hidden: page.hidden ? "0" : "1" }}
            submit={page.hidden ? "Show my page" : "Hide my page"}
            gap={3}
          >
            <p>
              {page.hidden ? (
                "Your page is hidden."
              ) : page.slug ? (
                <>
                  Your page is at <Link to={`/people/${page.slug}`}>/people/{page.slug}</Link>.
                </>
              ) : (
                "Your page gets its address at the next daily update."
              )}
            </p>
          </IntentForm>
        </Panel>
      ) : null}

      <PersonRecordPanels
        officers={officers}
        roles={roles}
        awards={awards}
        mentored={mentored}
        abstracts={abstracts}
      />

      {record?.meetings.length ? (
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
