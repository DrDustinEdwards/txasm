import { Breadcrumb } from "capsomer/react/breadcrumb";
import { routerRenderLink } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { Avatar } from "capsomer/react/avatar";
import { Pill } from "capsomer/react/status";
import "capsomer/avatar.css";
import "~/styles/member.css";
import { Text, Title } from "capsomer/react/text";
import "capsomer/breadcrumb.css";
import type { Route } from "./+types/people.$slug";
import { PersonRecordPanels } from "~/components/person-record";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess, orNotFound } from "~/lib/data-access";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { pageHead, siteNameOf } from "~/lib/site-meta";

// A person's public page: what the record holds, nothing else (data-access/people-profiles.ts). Who has one is the
// profile_roles setting; a person can hide theirs on My Record, and the page is a 404 while hidden. Stored at the edge
// like the other public pages; a hide, a show and an admin edit purge it (workers/app.ts purgeAfter).
export const headers = () => publicPageHeaders();

export async function loader({ context, params }: Route.LoaderArgs) {
  const da = getDataAccess(context.get(cloudflareContext).env);
  const profile = await orNotFound(da.people.getProfile(params.slug));
  // Only abstracts of meetings whose abstract pages are public are read, so each title links to its page.
  return { ...profile, abstracts: profile.abstracts.map((a) => ({ ...a, linked: true })) };
}

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  const person = loaderData?.person;
  const site = siteNameOf(matches);
  return pageHead(matches, {
    path: location.pathname,
    name: person?.displayName ?? "Person",
    description: [person?.displayName, person?.institution, site].filter(Boolean).join(", "),
    pageType: "ProfilePage",
    breadcrumbs: [
      { name: site, path: "/" },
      { name: person?.displayName ?? "Person", path: location.pathname },
    ],
  });
}

export default function Profile({ loaderData }: Route.ComponentProps) {
  const { person, officers, awards, mentored, abstracts, roles } = loaderData;
  // What the record says this person is, one word each, so the page opens on who they are to the branch.
  const standing = [
    officers.length > 0 ? "Branch officer" : null,
    roles.some(
      (r) => r.role === "organizer" || r.role === "program_chair" || r.role === "local_host",
    )
      ? "Meeting organizer"
      : null,
    awards.length > 0 ? "Award recipient" : null,
    mentored.length > 0 ? "Award mentor" : null,
    abstracts.length > 0 ? "Presenter" : null,
  ].filter((label): label is string => label !== null);
  return (
    <Stack gap={6}>
      <Stack as="header" gap={4}>
        <Breadcrumb
          renderLink={routerRenderLink}
          items={[{ label: "Home", href: "/" }, { label: person.displayName }]}
        />
        <div className="profile-head">
          <Avatar name={person.displayName} size="lg" />
          <Stack gap={2}>
            <Title as="h1" size={2}>
              {person.displayName}
            </Title>
            {person.institution ? <Text>{person.institution}</Text> : null}
            {standing.length > 0 ? (
              <div className="cap-cluster">
                {standing.map((label) => (
                  <Pill key={label}>{label}</Pill>
                ))}
              </div>
            ) : null}
            {person.orcid ? (
              <Text>
                ORCID:{" "}
                <a href={`https://orcid.org/${person.orcid}`} rel="noopener">
                  {person.orcid}
                </a>
              </Text>
            ) : null}
          </Stack>
        </div>
      </Stack>
      <PersonRecordPanels
        officers={officers}
        roles={roles}
        awards={awards}
        mentored={mentored}
        abstracts={abstracts}
      />
    </Stack>
  );
}
