import { Breadcrumb } from "capsomer/react/breadcrumb";
import { routerRenderLink } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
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
  return (
    <Stack gap={6}>
      <Stack as="header" gap={3}>
        <Breadcrumb
          renderLink={routerRenderLink}
          items={[{ label: "Home", href: "/" }, { label: person.displayName }]}
        />
        <Title as="h1" size={2}>
          {person.displayName}
        </Title>
        {person.institution ? <Text>{person.institution}</Text> : null}
        {person.orcid ? (
          <Text>
            ORCID:{" "}
            <a href={`https://orcid.org/${person.orcid}`} rel="noopener">
              {person.orcid}
            </a>
          </Text>
        ) : null}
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
