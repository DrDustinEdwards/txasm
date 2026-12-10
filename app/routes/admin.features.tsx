import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { Link } from "capsomer/react/link";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import type { Route } from "./+types/admin.features";
import { AdminPage } from "~/components/admin-page";
import { requireAdminEntry } from "~/lib/auth.server";
import { FEATURE_SECTIONS } from "~/lib/admin-features";
import { pageTitle } from "~/lib/site-meta";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Features"));
}

// Anyone who may enter the admin area (an admin, an officer with an area, a chair) may read this; it changes nothing.
export async function loader({ request }: Route.LoaderArgs) {
  await requireAdminEntry(request);
  return null;
}

export default function AdminFeatures() {
  return (
    <AdminPage title="Features">
      {FEATURE_SECTIONS.map((section) => (
        <Stack as="section" gap={3} key={section.id} aria-labelledby={`${section.id}-heading`}>
          <Title as="h2" size={4} id={`${section.id}-heading`}>
            {section.title}
          </Title>
          {section.who ? (
            <Text size="small" tone="muted">
              Who: {section.who}
            </Text>
          ) : null}
          <ul className="divided">
            {section.items.map((item) => (
              <li key={item.text} className="row-pad">
                <Stack gap={1}>
                  <Text>{item.text}</Text>
                  {item.who ? (
                    <Text as="span" size="small" tone="muted">
                      Who: {item.who}
                    </Text>
                  ) : null}
                  {item.to ? <Link to={item.to}>{item.label}</Link> : null}
                </Stack>
              </li>
            ))}
          </ul>
        </Stack>
      ))}
    </AdminPage>
  );
}
