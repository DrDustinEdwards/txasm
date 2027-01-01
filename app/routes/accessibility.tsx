import { Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { ACCESSIBILITY_PATH } from "@drdustinedwards/site-helpers/accessibility";
import { statementHtml } from "~/lib/accessibility-statement";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import type { Route } from "./+types/accessibility";
import { SITE_HOST, pageHead } from "~/lib/site-meta";
import { RichText } from "capsomer/react/trusted-html";

import homeStyles from "~/styles/home-officers.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

export const headers = () => publicPageHeaders();

// The statement names the domain, from the one origin the canonical addresses use.

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: ACCESSIBILITY_PATH,
    name: statementHtml(SITE_HOST).title,
    description: statementHtml(SITE_HOST).description,
  });
}

export default function Accessibility() {
  return (
    <Stack gap={7}>
      <Stack as="header" gap={4}>
        <Title as="h1" size={2}>
          {statementHtml(SITE_HOST).title}
        </Title>
      </Stack>
      <RichText html={statementHtml(SITE_HOST).html} className="cap-stack ho-statement" measure />
    </Stack>
  );
}
