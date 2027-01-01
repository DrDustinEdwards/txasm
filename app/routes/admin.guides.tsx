import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { AnchorBar } from "capsomer/react/anchor-bar";
import { Link } from "capsomer/react/link";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { privateMeta } from "@drdustinedwards/site-helpers/head";
import type { Route } from "./+types/admin.guides";
import { useMeetingPages } from "~/components/admin-action";
import { AdminPage } from "~/components/admin-page";
import { GUIDES } from "~/lib/admin-guides";
import { requireAdminEntry } from "~/lib/auth.server";
import { getDataAccess } from "~/lib/data-access";
import { runningMeetingId } from "~/lib/running-meeting.server";
import { pageTitle } from "~/lib/site-meta";
import "capsomer/anchor-bar.css";
import "~/styles/admin-pages.css";

export function meta({ matches }: Route.MetaArgs) {
  return privateMeta(pageTitle(matches, "Guides"));
}

// Anyone who may enter the admin area may read this; it changes nothing. A step links its page in the meeting being
// run now, as a Features card does.
export async function loader({ request, context }: Route.LoaderArgs) {
  const { actor } = await requireAdminEntry(request);
  const { editions } = getDataAccess(context.get(cloudflareContext).env);
  return { meetingId: await runningMeetingId(actor, editions) };
}

export default function AdminGuides({ loaderData }: Route.ComponentProps) {
  const pages = useMeetingPages(loaderData.meetingId);
  return (
    <AdminPage title="Guides">
      <div className="features-layout">
        <aside className="features-aside">
          <AnchorBar
            always
            orientation="vertical"
            label="Guides"
            sections={GUIDES.map((guide) => ({ id: guide.id, label: guide.title }))}
          />
        </aside>
        <Stack gap={8}>
          {GUIDES.map((guide) => (
            <section key={guide.id} id={guide.id} className="features-band">
              <Stack gap={4}>
                <Stack gap={1}>
                  <Title as="h2" size={4}>
                    {guide.title}
                  </Title>
                  <Text tone="muted">{guide.when}</Text>
                </Stack>
                <ol className="guide-steps">
                  {guide.steps.map((step) => {
                    const page = step.page ? pages.get(`meeting:${step.page}`) : undefined;
                    return (
                      <li key={step.title}>
                        <Text as="span" weight="strong">
                          {step.title}
                        </Text>
                        <Text as="span">{step.text}</Text>
                        {page ? <Link to={page.href}>{page.label}</Link> : null}
                      </li>
                    );
                  })}
                </ol>
              </Stack>
            </section>
          ))}
        </Stack>
      </div>
    </AdminPage>
  );
}
