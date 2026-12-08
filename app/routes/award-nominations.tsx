import "../styles/awards.css";
import { Text, Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ButtonLink } from "capsomer/react/link";
import type { Route } from "./+types/award-nominations";
import { getDataAccess } from "~/lib/data-access";
import { pageHead } from "~/lib/site-meta";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { pagePreviewContext } from "~/lib/preview-context";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { RichText } from "capsomer/react/trusted-html";
import { wrapRendered } from "@drdustinedwards/site-helpers/stored-render";
import { withDeadlineYear } from "~/lib/nominations";
import { htmlToText } from "@drdustinedwards/site-helpers/text";

// The same for every reader, so the edge stores it (workers/app.ts); admin and Carrel writes purge it.
export const headers = () => publicPageHeaders();

export async function loader({ context }: Route.LoaderArgs) {
  const preview = context.get(pagePreviewContext);
  const page =
    preview?.slug === "award-nominations"
      ? preview.page
      : await getDataAccess(context.get(cloudflareContext).env).pages.published(
          "award-nominations",
        );
  if (!page) throw new Response("Not found", { status: 404 });
  // One contents link for each award the page describes: its h2 headings that carry an id.
  const contents = [...page.html.matchAll(/<h2[^>]*\sid="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/g)].map(
    (m) => ({ id: m[1], label: htmlToText(m[2]) }),
  );
  return { ...page, html: withDeadlineYear(page.html, new Date()), contents };
}

export function meta({ matches, loaderData }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/award-nominations",
    name: loaderData?.title ?? "Award nominations",
    description:
      loaderData?.description || "How to nominate a member for a Texas Branch ASM award.",
    search: loaderData?.searchFields,
  });
}

export default function AwardNominations({ loaderData }: Route.ComponentProps) {
  const { contents } = loaderData;
  return (
    <div className="cap-column cap-stack" data-width="reading" data-gap="5">
      <Stack as="header" gap={3}>
        <Title as="h1" size={2}>
          {loaderData.title}
        </Title>
        <Text className="aw-lead">
          Nominate a colleague or student, or apply yourself where the rules allow it. Find your
          award below, gather what it asks for, and send everything to the Branch President before
          the deadline it names.
        </Text>
        <div>
          <ButtonLink to="/branch-officers" variant="primary">
            Find the Branch President
          </ButtonLink>{" "}
          <ButtonLink to="/awards">See all awards</ButtonLink>
        </div>
      </Stack>

      {contents.length > 1 ? (
        <nav aria-label="Awards on this page">
          <Title as="h2" size={5}>
            Jump to an award
          </Title>
          <ul className="aw-contents">
            {contents.map((c) => (
              <li key={c.id}>
                <a href={`#${c.id}`}>{c.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      <RichText
        className="page-prose aw-nom-prose"
        html={wrapRendered(loaderData.html, loaderData.renderVersion)}
      />
    </div>
  );
}
