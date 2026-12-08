import { Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import {
  accessibilityStatement,
  ACCESSIBILITY_PATH,
} from "@drdustinedwards/site-helpers/accessibility";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import type { Route } from "./+types/accessibility";
import { pageHead } from "~/lib/site-meta";
import { RichText } from "capsomer/react/trusted-html";

import homeStyles from "~/styles/home-officers.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

export const headers = () => publicPageHeaders();

// The statement is the network's shared text (Prelum); only the name, the contact page and the date are this site's.
const STATEMENT = accessibilityStatement({
  siteName: "txasm.org",
  contact: { href: "/contact", label: "the contact page" },
  date: "2026-12-08",
  // Built from Capsomer; links in running text are semibold in the link color (no link.css marks), WCAG 1.4.1 by weight.
  capsomer: true,
  links: "bold",
  // Known gaps, checked against the archive files on 2026-12-08. Prelum prints them as "Known limitations".
  limitations: [
    "Nine historical PDFs in the archive are scans with no text layer, so a screen reader finds nothing in them: the Fall 1979, Fall 1981, Fall 1982, Fall 1983, Fall 1984, Spring 1982, Spring 1983 and Fall 1991 programs, and the Fall 1991 newsletter file, which is the same scan as the Fall 1991 program. If you need one of them in another form, tell us through the contact page.",
    "The Spring 2023 program PDF has a damaged text layer, so a screen reader reads it as meaningless characters.",
    "The Fall 2017 abstract list gives titles and presenters only, because the printed book for that meeting has no abstract text.",
  ],
});

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: ACCESSIBILITY_PATH,
    name: STATEMENT.title,
    description: STATEMENT.description,
  });
}

export default function Accessibility() {
  return (
    <Stack gap={7}>
      <Stack as="header" gap={4}>
        <Title as="h1" size={2}>
          {STATEMENT.title}
        </Title>
      </Stack>
      <RichText html={STATEMENT.html} className="cap-stack ho-statement" measure />
    </Stack>
  );
}
