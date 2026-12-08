import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Link } from "capsomer/react/link";
import type { Route } from "./+types/my.record";
import { pageTitle } from "~/lib/site-meta";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { requireUser } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { termLabel } from "~/lib/data-access/officers";
import { MembershipLine, ServedList } from "~/components/person-service";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "My record"));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const user = await requireUser(request);
  const da = getDataAccess(context.get(cloudflareContext).env);
  return { record: await da.people.recordForEmail(user.email) };
}

export default function MyRecord({ loaderData }: Route.ComponentProps) {
  const { record } = loaderData;
  if (!record) {
    return (
      <Stack gap={4}>
        <Title as="h1" size={2}>
          My record
        </Title>
        <Text>
          No record is linked to the address you signed in with. Your submitted abstracts are under{" "}
          <Link to="/my/abstracts">My abstracts</Link>.
        </Text>
      </Stack>
    );
  }
  const { person, officers, awards, mentored, abstracts, roles, membership } = record;
  return (
    <Stack gap={6}>
      <Title as="h1" size={2}>
        {person.displayName}
      </Title>
      {person.institution ? <Text>{person.institution}</Text> : null}
      <Stack as="section" gap={3} aria-labelledby="record-membership">
        <Title as="h2" size={3} id="record-membership">
          Membership
        </Title>
        <Text>
          <MembershipLine membership={membership} />
        </Text>
      </Stack>
      <Stack as="section" gap={3} aria-labelledby="record-service">
        <Title as="h2" size={3} id="record-service">
          Service to the branch
        </Title>
        {officers.length === 0 ? (
          <Text>None on record.</Text>
        ) : (
          <ul>
            {officers.map((o) => (
              <li key={o.id}>
                {o.role ?? "Advisory board"}
                {termLabel(o) ? `, ${termLabel(o)}` : ""}
              </li>
            ))}
          </ul>
        )}
      </Stack>
      <Stack as="section" gap={3} aria-labelledby="record-meetings">
        <Title as="h2" size={3} id="record-meetings">
          Service at meetings
        </Title>
        {roles.length === 0 ? <Text>None on record.</Text> : <ServedList roles={roles} />}
      </Stack>
      <Stack as="section" gap={3} aria-labelledby="record-awards">
        <Title as="h2" size={3} id="record-awards">
          Awards
        </Title>
        {awards.length === 0 && mentored.length === 0 ? (
          <Text>None on record.</Text>
        ) : (
          <ul>
            {awards.map((a) => (
              <li key={a.id}>
                <Link to={`/awards/${a.awardSlug}`}>{a.award}</Link>, {a.year}
              </li>
            ))}
            {mentored.map((a) => (
              <li key={a.id}>
                Mentor of {a.student}, {a.award} {a.year}
              </li>
            ))}
          </ul>
        )}
      </Stack>
      <Stack as="section" gap={3} aria-labelledby="record-abstracts">
        <Title as="h2" size={3} id="record-abstracts">
          Abstracts
        </Title>
        {abstracts.length === 0 ? (
          <Text>None on record.</Text>
        ) : (
          <ul>
            {abstracts.map((a) => (
              <li key={a.id}>
                {a.title} ({a.meeting})
              </li>
            ))}
          </ul>
        )}
      </Stack>
    </Stack>
  );
}
