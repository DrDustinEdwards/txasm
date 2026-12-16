// jscpd:ignore-start (a document series' route files are parallel: the newsletters' routes read the same way)
import type { Route } from "./+types/archives.$slug";
import { ArchiveDocument } from "~/components/archive-document";
import { loadDocumentPage } from "~/lib/document-page.server";
import { historyGroup } from "~/lib/history-groups";
import { pageHead, siteLabels } from "~/lib/site-meta";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import documentPage from "~/styles/document-page.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: documentPage }];

export const headers = () => publicPageHeaders();

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  const title = loaderData?.doc?.title ?? "Archives";
  return pageHead(matches, {
    path: location.pathname,
    name: title,
    description: `${title}, from the ${siteLabels(matches).full} Archives: the PDF to read in the browser or download.`,
  });
}

export function loader({ context, params }: Route.LoaderArgs) {
  const group = historyGroup(params.slug);
  return loadDocumentPage(context, "other", params.slug, (s) => historyGroup(s) === group);
}

export default function ArchiveDocumentPage({ loaderData }: Route.ComponentProps) {
  return <ArchiveDocument {...loaderData} />;
}
// jscpd:ignore-end
