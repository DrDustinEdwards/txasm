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
import { sponsorRegisterHref } from "~/lib/registration-info.server";

// The same for every reader, so the edge stores it (workers/app.ts); Carrel and admin writes purge it.
export const headers = () => publicPageHeaders();

// The levels, prices and benefits are a Carrel page (seeded by migration 0071 with the old site's, one section per
// level); the button goes to the next meeting's register page, where the levels are fees.
export async function loader({ context }: Route.LoaderArgs) {
  const preview = context.get(pagePreviewContext);
  const da = getDataAccess(context.get(cloudflareContext).env);
  const [page, registerHref] = await Promise.all([
    preview?.slug === "sponsorship" ? preview.page : da.pages.published("sponsorship"),
    sponsorRegisterHref(da),
  ]);
  if (!page) throw new Response("Not found", { status: 404 });
  const { action, rest } = leadingAction(page.html);
  return { ...page, html: rest, action, registerHref };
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
  const { action, registerHref } = loaderData;
  return (
    <Stack gap={6}>
      <Title as="h1" size={2}>
        {PAGES.sponsorship.name}
      </Title>
      {/* Registering here replaces the Carrel page's own button, so the page has one. */}
      {registerHref ? (
        <div>
          <ButtonLink to={registerHref} variant="primary" data-no-prefetch>
            Register as a Sponsor
          </ButtonLink>
        </div>
      ) : action ? (
        <div>
          <ButtonLink href={action.href} variant="primary">
            {action.label}
          </ButtonLink>
        </div>
      ) : null}
      <RichText
        className="page-prose"
        html={wrapRendered(loaderData.html, loaderData.renderVersion)}
      />
    </Stack>
  );
}
