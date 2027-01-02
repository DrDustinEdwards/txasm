import { Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink } from "capsomer/react/link";
import { RichText } from "capsomer/react/trusted-html";
import { wrapRendered } from "@drdustinedwards/site-helpers/stored-render";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import type { Route } from "./+types/sponsorship";
import { getDataAccess } from "~/lib/data-access";
import { pageHead, siteNameOf } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { leadingAction } from "~/lib/page-action";
import { pagePreviewContext } from "~/lib/preview-context";
import { sponsorLevels } from "~/lib/registration-info.server";

// The same for every reader, so the edge stores it (workers/app.ts); Carrel and admin writes purge it.
export const headers = () => publicPageHeaders();

// The text and benefits are a Carrel page (seeded by migration 0071 with the old site's, one section per level); the
// levels a sponsor registers as, with their prices, are the next meeting's fees.
export async function loader({ context }: Route.LoaderArgs) {
  const preview = context.get(pagePreviewContext);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [page, sponsors] = await Promise.all([
    preview?.slug === "sponsorship" ? preview.page : da.pages.published("sponsorship"),
    sponsorLevels(da),
  ]);
  if (!page) throw new Response("Not found", { status: 404 });
  const { action, rest } = leadingAction(page.html);
  return { ...page, html: rest, action, sponsors };
}

export function meta({ matches, loaderData }: Route.MetaArgs) {
  return pageHead(matches, {
    path: PAGES.sponsorship.path,
    name: PAGES.sponsorship.name,
    description:
      loaderData?.description ||
      `Sponsorship levels and benefits for ${siteNameOf(matches)} meetings.`,
    search: loaderData?.searchFields,
  });
}

export default function Sponsorship({ loaderData }: Route.ComponentProps) {
  const { action, sponsors } = loaderData;
  return (
    <Stack gap={6}>
      <Title as="h1" size={2}>
        {PAGES.sponsorship.name}
      </Title>
      {/* Registering here replaces the Carrel page's own button, so the page has one. */}
      {action && !sponsors?.registerHref ? (
        <div>
          <ButtonLink href={action.href} variant="primary">
            {action.label}
          </ButtonLink>
        </div>
      ) : null}
      {sponsors ? (
        <Stack as="section" gap={3} aria-labelledby="sponsor-levels">
          <Title as="h2" id="sponsor-levels" size={4}>
            Sponsor Levels
          </Title>
          <p>{sponsors.meeting}</p>
          <ul className="divided">
            {sponsors.levels.map((level) => (
              <li key={level.id} className="row-pad">
                <div className="cap-spread">
                  <strong>{level.label}</strong>
                  <strong className="tabular">{level.price}</strong>
                </div>
                {level.description ? <p>{level.description}</p> : null}
              </li>
            ))}
          </ul>
          {sponsors.registerHref ? (
            <div>
              <ButtonLink to={sponsors.registerHref} variant="primary" data-no-prefetch>
                Register as a Sponsor
              </ButtonLink>
            </div>
          ) : null}
        </Stack>
      ) : null}
      <RichText
        className="page-prose"
        html={wrapRendered(loaderData.html, loaderData.renderVersion)}
      />
    </Stack>
  );
}
