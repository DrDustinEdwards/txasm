import { Text, Title } from "capsomer/react/text";
import { DATE_MEDIUM } from "~/lib/format";
import { Empty } from "capsomer/react/empty";
import { Panel } from "capsomer/react/panel";
import { Pill } from "capsomer/react/status";
import { Link } from "capsomer/react/link";
import { RichText } from "capsomer/react/trusted-html";
import { formatDate } from "capsomer/behavior/time";
import type { Route } from "./+types/my.record";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireUser } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { termLabel } from "~/lib/data-access/officers";
import { MEETING_ROLE_LABELS } from "~/lib/vocab";
import "~/styles/member.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "My record"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = await requireUser(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  return { record: await da.people.recordForEmail(user.email) };
}

const DAY = DATE_MEDIUM;

export default function MyRecord({ loaderData }: Route.ComponentProps) {
  const { record } = loaderData;
  if (!record) {
    return (
      <div className="member-page">
        <div className="member-head">
          <Title as="h1" size={2}>
            My record
          </Title>
          <p>What the branch has on file for you: membership, service, awards and abstracts.</p>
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
        <p className="member-eyebrow">My record</p>
        <Title as="h1" size={2}>
          {person.displayName}
        </Title>
        {person.institution ? <p>{person.institution}</p> : null}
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
            <span>Not a member yet. Membership starts when your registration is paid.</span>
          )}
        </p>
      </div>

      {none ? (
        <Empty
          kind="nothing-yet"
          title="No service, awards or accepted abstracts are on record yet."
        />
      ) : null}

      {officers.length > 0 ? (
        <Panel title="Service to the branch" count={officers.length}>
          <ul className="member-timeline">
            {officers.map((o) => (
              <li key={o.id}>
                <span className="when">{termLabel(o) || "Term not recorded"}</span>
                <span>{o.role ?? "Advisory board"}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {roles.length > 0 ? (
        <Panel title="Service at meetings" count={roles.length}>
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
                <span className="when">{a.year}</span>
                <Link to={`/awards/${a.awardSlug}`}>{a.award}</Link>
              </li>
            ))}
            {mentored.map((a) => (
              <li key={a.id}>
                <span className="when">{a.year}</span>
                <span>
                  Mentor of {a.student}, {a.award}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {abstracts.length > 0 ? (
        <Panel title="Accepted abstracts" count={abstracts.length}>
          <ul className="member-timeline">
            {abstracts.map((a) => (
              <li key={a.id}>
                <span className="when">{a.meeting}</span>
                <RichText as="span" html={a.title} fallback="Untitled abstract" />
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <Text size="small" tone="muted">
        Something missing or wrong? <Link to="/contact">Tell the branch</Link>. Your submitted and
        draft abstracts are under <Link to="/my/abstracts">My abstracts</Link>.
      </Text>
    </div>
  );
}
