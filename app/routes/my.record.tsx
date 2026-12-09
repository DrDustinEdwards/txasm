import { Text, Title } from "capsomer/react/text";
import { DATE_MEDIUM } from "~/lib/format";
import { Empty } from "capsomer/react/empty";
import { Pill } from "capsomer/react/status";
import { Link } from "capsomer/react/link";
import { formatDate } from "capsomer/behavior/time";
import type { Route } from "./+types/my.record";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { readForm } from "@dustinedwards/site-runtime/body";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Form, useActionData, useNavigation } from "react-router";
import { Panel } from "capsomer/react/panel";
import { Stack } from "capsomer/react/stack";
import { requireActor, requireUser } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { PersonRecordPanels } from "~/components/person-record";
import { MeetingsList } from "~/components/person-service";
import { MyCertificates, MyPagesNav } from "~/components/member-parts";
import "~/styles/member.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "My Record"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor, user } = await requireActor(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  return {
    record: await da.people.recordForEmail(user.email),
    page: await da.people.ownPage(user),
    certificates: await da.certificates.mine(actor),
  };
}

// Hiding or showing the person's own public page (/people/<slug>). A write under /my purges the stored pages
// (workers/app.ts purgeAfter), so the page and the links to it go or come back at once.
export async function action({ request, context }: Route.ActionArgs) {
  const user = await requireUser(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const form = await readForm(request, 1024);
  if (form.get("intent") !== "page") return { error: "Unknown action." };
  const hidden = form.get("hidden") === "1";
  await da.people.setOwnPageHidden(user, hidden);
  return { ok: hidden ? "Your page is hidden." : "Your page is shown." };
}

const DAY = DATE_MEDIUM;

export default function MyRecord({ loaderData }: Route.ComponentProps) {
  const { record, page, certificates } = loaderData;
  const status = useActionStatus(useActionData<typeof action>());
  const submitting = useNavigation().state === "submitting";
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
          title="No record is linked to the address you signed in with."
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
          My Record: {person.displayName}
        </Title>
        {person.institution ? <p>{person.institution}</p> : null}
        <MyPagesNav current="/my/record" />
        <p className="member-facts">
          {membership ? (
            <>
              <Pill tone={membership.current ? "ok" : "warn"}>
                {membership.current ? "Member" : "Membership ended"}
              </Pill>
              <span>
                {membership.current ? "Until" : "Ended"} {formatDate(membership.endsAt, DAY)}
                {membership.meeting ? `, from registering for ${membership.meeting}` : ""}
              </span>
            </>
          ) : (
            <span>Not a member yet.</span>
          )}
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
          <Stack as={Form} method="post" gap={3}>
            <input type="hidden" name="intent" value="page" />
            <input type="hidden" name="hidden" value={page.hidden ? "0" : "1"} />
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
            <div>
              <button type="submit" disabled={submitting} className="cap-btn">
                {page.hidden ? "Show My Page" : "Hide My Page"}
              </button>
            </div>
          </Stack>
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
