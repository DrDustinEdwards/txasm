import type { Route } from "./+types/newsletters.$slug";
import { ArchiveDocument } from "~/components/archive-document";
import { loadDocumentPage } from "~/lib/document-page.server";
import { pageHead, siteLabels } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import documentPage from "~/styles/document-page.css?url";

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: documentPage }];

export const headers = () => publicPageHeaders();

export function meta({ matches, location, loaderData }: Route.MetaArgs) {
  const title = loaderData?.doc?.title ?? "Newsletter";
  return pageHead(matches, {
    path: location.pathname,
    name: title,
    description: `${title}, a newsletter of the ${siteLabels(matches).full}.`,
  });
}

// TODO (cutover redirects): confirm each newsletter slug matches the live path
// (for example /newsletters/fall-1991-newsletter) and add redirects for any that
// differ, so existing links and search results survive DNS cutover.
export function loader({ context, params }: Route.LoaderArgs) {
  return loadDocumentPage(context, "newsletter", params.slug);
}

export default function NewsletterPage({ loaderData }: Route.ComponentProps) {
  // An issue sits under the Archives, where the newsletters are listed, so its breadcrumb goes through the Archives.
  return (
    <ArchiveDocument
      {...loaderData}
      crumbs={[{ label: PAGES.archives.name, href: PAGES.archives.path }]}
    />
  );
}
