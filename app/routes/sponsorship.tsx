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

// The same for every reader, so the edge stores it (workers/app.ts); Carrel writes purge it.
export const headers = () => publicPageHeaders();

// The levels, prices and benefits are a Carrel page (seeded by migration 0071 with the old site's text, one section per level).
export async function loader({ context }: Route.LoaderArgs) {
  const preview = context.get(pagePreviewContext);
  const page =
    preview?.slug === "sponsorship"
      ? preview.page
      : await getDataAccess(context.get(cloudflareContext).env).pages.published("sponsorship");
  if (!page) throw new Response("Not found", { status: 404 });
  const { action, rest } = leadingAction(page.html);
  return { ...page, html: rest, action };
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
  const { action } = loaderData;
  return (
    <Stack gap={6}>
      <Title as="h1" size={2}>
        {PAGES.sponsorship.name}
      </Title>
      {action ? (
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
