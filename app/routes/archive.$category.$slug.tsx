import type { Route } from "./+types/archive.$category.$slug";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { getDataAccess } from "~/lib/data-access";
import { ArchiveDocument } from "~/components/archive-document";
import { archiveCategory, loadArchiveDocument } from "~/lib/document-nav";
import { pageHead, siteNameOf } from "~/lib/site-meta";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import documentPage from "~/styles/document-page.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: documentPage }];

export const headers = () => publicPageHeaders();

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  const title = loaderData?.doc?.title ?? "Document";
  return pageHead(matches, {
    path: location.pathname,
    name: title,
    description: `${title}, from the ${siteNameOf(matches)} archive of past meetings: the PDF to read in the browser or download.`,
  });
}

// TODO (cutover redirects): match the live per-document paths where reasonable
// and add redirects for any archive slugs that differ at DNS cutover.
export async function loader({ context, params }: Route.LoaderArgs) {
  const category = archiveCategory(params.category);
  if (!category) {
    throw new Response("Archive not found.", { status: 404 });
  }
  const da = getDataAccess(context.get(cloudflareContext).env);
  return loadArchiveDocument(da.documents, category, params.slug);
}

export default function ArchiveDocumentPage({ loaderData }: Route.ComponentProps) {
  return <ArchiveDocument {...loaderData} />;
}
